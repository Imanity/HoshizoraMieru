import {
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  LinearFilter,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
} from 'three';
import { fromHorizontal } from '../../core/astro/horizontal.ts';
import { FARTHEST_M, NEAREST_M, RELIEF_ROWS, type Skyline } from '../../core/terrain/skyline.ts';
import { type FrameState, RENDER_ORDER, type SkyLayer } from '../frame.ts';
import fragmentShader from '../shaders/ground.frag.glsl?raw';
import vertexShader from '../shaders/ground.vert.glsl?raw';
import { GLSL, type SkyUniforms } from '../sky-uniforms.ts';

/** 脚下到最近地面、最近地面到天际线各自的细分数，使网格贴合球面 */
const FOOT_ROWS = 14;
const RELIEF_SEGMENTS = 10;
const ROWS = FOOT_ROWS + RELIEF_SEGMENTS + 1;

/** 每个方位一条竖带，从正下方延伸到天际线。 */
function createGeometry({ azimuthCount, foot, top }: Skyline) {
  const columns = azimuthCount + 1;
  const positions = new Float32Array(columns * ROWS * 3);
  const uvs = new Float32Array(columns * ROWS * 2);
  const indices: number[] = [];
  for (let column = 0; column < columns; column++) {
    const a = column % azimuthCount;
    const azimuth = (2 * Math.PI * a) / azimuthCount;
    for (let row = 0; row < ROWS; row++) {
      const v = Math.max(0, row - FOOT_ROWS) / RELIEF_SEGMENTS;
      const altitude =
        row < FOOT_ROWS
          ? -Math.PI / 2 + ((foot[a] + Math.PI / 2) * row) / FOOT_ROWS
          : foot[a] + v * (top[a] - foot[a]);
      const i = column * ROWS + row;
      positions.set(fromHorizontal(azimuth, altitude), i * 3);
      // 对准首末两行的像素中心，使脚下只取到最近的地面
      uvs.set([(column + 0.5) / azimuthCount, (0.5 + v * (RELIEF_ROWS - 1)) / RELIEF_ROWS], i * 2);
      if (column < azimuthCount && row < ROWS - 1)
        indices.push(i, i + 1, i + ROWS, i + ROWS, i + 1, i + ROWS + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function createReliefTexture({ azimuthCount, relief }: Skyline) {
  const texture = new DataTexture(relief, azimuthCount, RELIEF_ROWS);
  texture.wrapS = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** 真实地形：天际线由网格给出，坡面明暗与空气透视由浮雕纹理给出。 */
export class GroundLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object: Mesh<BufferGeometry, ShaderMaterial>;
  private skyline: Skyline | null = null;

  constructor(shared: SkyUniforms) {
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      defines: {
        NEAREST_M: NEAREST_M.toFixed(1),
        LOG_RANGE: Math.log(FARTHEST_M / NEAREST_M).toFixed(6),
      },
      vertexShader,
      fragmentShader: `${GLSL.skyBrightness}\n${fragmentShader}`,
      uniforms: { ...shared, relief: { value: null } },
      side: DoubleSide,
      transparent: true, // 与其他图层一起按 renderOrder 排序
      depthTest: false,
      depthWrite: false,
    });
    this.object = new Mesh(new BufferGeometry(), material);
    this.object.frustumCulled = false;
    this.object.renderOrder = RENDER_ORDER.ground;
  }

  update({ skyline, layers }: FrameState) {
    this.object.visible = layers.ground;
    if (skyline !== this.skyline) {
      this.disposeTerrain();
      this.skyline = skyline;
      this.object.geometry = createGeometry(skyline);
      this.object.material.uniforms.relief.value = createReliefTexture(skyline);
    }
    return false;
  }

  private disposeTerrain() {
    this.object.geometry.dispose();
    this.object.material.uniforms.relief.value?.dispose();
  }

  dispose() {
    this.disposeTerrain();
    this.object.material.dispose();
  }
}
