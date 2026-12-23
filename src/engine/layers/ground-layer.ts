import {
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  LinearFilter,
  Mesh,
  type PixelFormat,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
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

/** 与浮雕逐像素对应的贴图 */
function createTexture(data: Uint8Array, azimuthCount: number, format: PixelFormat) {
  const texture = new DataTexture(data, azimuthCount, RELIEF_ROWS, format);
  texture.wrapS = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const noSnow = () => new DataTexture(new Uint8Array(1), 1, 1, RedFormat);

/** 真实地形：天际线由网格给出，坡面明暗、积雪与空气透视由贴图给出。 */
export class GroundLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object: Mesh<BufferGeometry, ShaderMaterial>;
  private skyline: Skyline | null = null;
  private snow: Uint8Array | null = null;

  constructor(shared: SkyUniforms) {
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      defines: {
        NEAREST_M: NEAREST_M.toFixed(1),
        LOG_RANGE: Math.log(FARTHEST_M / NEAREST_M).toFixed(6),
      },
      vertexShader,
      fragmentShader: `${GLSL.skyBrightness}\n${fragmentShader}`,
      uniforms: { ...shared, relief: { value: null }, snow: { value: noSnow() } },
      side: DoubleSide,
      transparent: true, // 与其他图层一起按 renderOrder 排序
      depthTest: false,
      depthWrite: false,
    });
    this.object = new Mesh(new BufferGeometry(), material);
    this.object.frustumCulled = false;
    this.object.renderOrder = RENDER_ORDER.ground;
  }

  update({ skyline, snow, layers }: FrameState) {
    const { uniforms } = this.object.material;
    this.object.visible = layers.ground;
    if (skyline !== this.skyline) {
      this.disposeTerrain();
      this.skyline = skyline;
      this.object.geometry = createGeometry(skyline);
      uniforms.relief.value = createTexture(skyline.relief, skyline.azimuthCount, RGBAFormat);
    }
    if (snow !== this.snow) {
      uniforms.snow.value.dispose();
      this.snow = snow;
      uniforms.snow.value = snow ? createTexture(snow, skyline.azimuthCount, RedFormat) : noSnow();
      uniforms.snow.value.needsUpdate = true;
    }
    return false;
  }

  private disposeTerrain() {
    this.object.geometry.dispose();
    this.object.material.uniforms.relief.value?.dispose();
  }

  dispose() {
    this.disposeTerrain();
    this.object.material.uniforms.snow.value.dispose();
    this.object.material.dispose();
  }
}
