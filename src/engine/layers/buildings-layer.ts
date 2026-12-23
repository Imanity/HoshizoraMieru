import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  GLSL3,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  Mesh,
  NoBlending,
  RedFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { BUILT_UP_SIZE } from '../../core/buildings/built-up.ts';
import {
  COOL_LAMP,
  HOME_WINDOW,
  litShares,
  OFFICE_WINDOW,
  WARM_LAMP,
} from '../../core/buildings/lamps.ts';
import { WALL_STRIDE } from '../../core/buildings/massing.ts';
import { LAMP_COLOR } from '../../core/photometry/light-pollution.ts';
import { eastNorthOf } from '../../core/terrain/geodesy.ts';
import type { Buildings } from '../../data/buildings.ts';
import { BuildingShadows } from '../building-shadows.ts';
import { type FrameState, RENDER_ORDER, type SkyLayer } from '../frame.ts';
import fragmentShader from '../shaders/building.frag.glsl?raw';
import building from '../shaders/building.glsl?raw';
import roof from '../shaders/building-roof.vert.glsl?raw';
import wall from '../shaders/building-wall.vert.glsl?raw';
import daylight from '../shaders/daylight.glsl?raw';
import scattering from '../shaders/scattering.glsl?raw';
import terrain from '../shaders/terrain.glsl?raw';
import { GLSL, type SkyUniforms } from '../sky-uniforms.ts';
import { replaceTexture } from './array-texture.ts';
import { emptyGeometry } from './empty-geometry.ts';
import type { GroundLayer } from './ground-layer.ts';
import { placeholder } from './map-texture.ts';
import { TERRAIN_DEFINES } from './terrain-uniforms.ts';

const vector = (values: number[]) => `vec3(${values.map((v) => v.toFixed(5)).join(', ')})`;
const DEFINES = {
  ...TERRAIN_DEFINES,
  WARM_LAMP: vector(WARM_LAMP),
  COOL_LAMP: vector(COOL_LAMP),
  HOME_WINDOW: HOME_WINDOW.toFixed(1),
  OFFICE_WINDOW: OFFICE_WINDOW.toFixed(1),
};
/** 地平线附近的日月；更低时不投下影子 */
const LOWEST_LIGHT = 0.005;

/** 每面墙一个四边形 */
function createWalls({ walls, wallTints }: Buildings) {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const buffer = new InstancedInterleavedBuffer(walls, WALL_STRIDE);
  ['ends', 'rise', 'bays'].forEach((name, i) => {
    geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, 4 * i));
  });
  const tints = new InstancedInterleavedBuffer(wallTints, 4);
  geometry.setAttribute('wallTint', new InterleavedBufferAttribute(tints, 4, 0, true));
  geometry.instanceCount = walls.length / WALL_STRIDE;
  return geometry;
}

function createRoofs({ roofs, roofNormals, roofTints }: Buildings) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(roofs, 3));
  geometry.setAttribute('normal', new BufferAttribute(roofNormals, 4, true));
  geometry.setAttribute('roofTint', new BufferAttribute(roofTints, 4, true));
  return geometry;
}

const SHAPES = [
  { shape: wall, create: createWalls, empty: () => emptyGeometry('position') },
  { shape: roof, create: createRoofs, empty: () => emptyGeometry('position', 'normal') },
];

function builtUpTexture({ builtUp }: Buildings) {
  const texture = new DataTexture(builtUp, BUILT_UP_SIZE, BUILT_UP_SIZE, RedFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** 四周的建筑。接在地面之后绘制，由深度缓冲决定与山体、彼此之间的遮挡。 */
export class BuildingsLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object = new Group();
  private readonly uniforms = {
    shift: { value: new Vector3() },
    litShares: { value: new Vector2() },
  };
  private readonly meshes;
  private readonly casting = new Scene();
  private readonly shadows;
  private buildings: FrameState['buildings'] = null;
  private ground: FrameState['ground'] = null;
  /** 现有地形所属的机位；移动后，新地形就绪前仍是原来的 */
  private home: FrameState['site'] | null = null;
  /** 每当建筑更换或移动就换成新的，影子据此重画 */
  private placement = {};
  /** 投下影子的光源 */
  private light: Vector3 | null = null;

  constructor(
    private readonly shared: SkyUniforms,
    terrainUniforms: GroundLayer['terrain'],
  ) {
    this.shadows = new BuildingShadows(shared);
    const uniforms = { ...shared, ...terrainUniforms, ...this.uniforms };
    this.meshes = SHAPES.map(({ shape, create, empty }) => {
      const vertexShader = `${GLSL.constants}\n${building}\n${shape}`;
      const visible = new ShaderMaterial({
        glslVersion: GLSL3,
        defines: DEFINES,
        vertexShader,
        fragmentShader: [
          GLSL.skyBrightness,
          scattering,
          GLSL.view,
          terrain,
          daylight,
          fragmentShader,
        ].join('\n'),
        uniforms,
        side: DoubleSide,
        transparent: true, // 与其他图层一起按 renderOrder 排序
        blending: NoBlending,
      });
      const casting = new ShaderMaterial({
        glslVersion: GLSL3,
        defines: { CASTING: true },
        vertexShader,
        fragmentShader: 'void main() {}',
        uniforms: this.uniforms,
        side: DoubleSide,
        colorWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 4,
      });
      const mesh = new Mesh<BufferGeometry, ShaderMaterial>(empty(), visible);
      const shadow = new Mesh<BufferGeometry, ShaderMaterial>(mesh.geometry, casting);
      mesh.renderOrder = RENDER_ORDER.buildings;
      for (const each of [mesh, shadow]) each.frustumCulled = false;
      this.object.add(mesh);
      this.casting.add(shadow);
      return { mesh, shadow, create, empty };
    });
  }

  update(frame: FrameState) {
    const { buildings, ground, site } = frame;
    const { uniforms, shared } = this;
    const moved = ground !== this.ground;
    if (moved) {
      this.ground = ground;
      this.home = site;
    }
    const changed = buildings !== this.buildings;
    if (changed) {
      this.buildings = buildings;
      for (const { mesh, shadow, create, empty } of this.meshes) {
        mesh.geometry.dispose();
        mesh.geometry = buildings ? create(buildings) : empty();
        shadow.geometry = mesh.geometry;
      }
      replaceTexture(
        shared.builtUp,
        buildings ? builtUpTexture(buildings) : placeholder([0, 0, 0]),
      );
    }
    if ((moved || changed) && buildings && ground && this.home) {
      const [east, north] = eastNorthOf(this.home)(buildings.site);
      const up = buildings.site.eyeElevationM - ground.levels[0].eyeElevationM;
      uniforms.shift.value.set(east, north, up);
      shared.builtUpCenter.value.set(east, north);
      this.placement = {};
    }
    this.object.visible = frame.layers.ground && buildings !== null && buildings.count > 0;
    uniforms.litShares.value.set(...litShares(frame.localHour));
    shared.streetLight.value.set(...LAMP_COLOR).multiplyScalar(frame.streetLight);
    const { sunlight, moonlight } = frame.lighting;
    const { direction } = sunlight[1] > moonlight[1] ? frame.sky.sun : frame.sky.moon;
    this.light =
      this.object.visible && direction[2] > LOWEST_LIGHT ? new Vector3(...direction) : null;
    return false;
  }

  /** 绘制画面之前，先由光源的方向画一遍 */
  castShadows(renderer: WebGLRenderer) {
    this.shadows.render(renderer, this.casting, this.light, this.buildings, this.placement);
  }

  dispose() {
    this.shadows.dispose();
    this.shared.builtUp.value.dispose();
    for (const { mesh, shadow } of this.meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      shadow.material.dispose();
    }
  }
}
