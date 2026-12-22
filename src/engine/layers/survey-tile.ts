import { pixcoord2VecNest } from 'healpix-ts';
import {
  BufferGeometry,
  Float32BufferAttribute,
  GLSL3,
  LinearMipmapLinearFilter,
  Mesh,
  ShaderMaterial,
  Texture,
} from 'three';
import { surfaceBrightnessToLuminance } from '../../core/photometry/units.ts';
import fragmentShader from '../shaders/survey.frag.glsl?raw';
import vertexShader from '../shaders/survey.vert.glsl?raw';
import { GLSL, type SkyUniforms } from '../sky-uniforms.ts';

/**
 * DSS 彩色瓦片的反拉伸：亮度 = ZERO_POINT · (e^(STRETCH·v) − 1)。
 * 由 tools/calibrate-dss.ts 对 12 个天体测光拟合得到，结论见 docs/rendering.md。
 */
const STRETCH = 2;
const ZERO_POINT = surfaceBrightnessToLuminance(22);
/** 影像所能表达的最高亮度，cd/m² */
export const MAX_LUMINANCE = ZERO_POINT * (Math.exp(STRETCH) - 1);

const FADE_MS = 350;
/** 每边细分数，使瓦片弯曲边缘的误差远小于 1 像素 */
const SEGMENTS = 16;

const indices = Array.from({ length: SEGMENTS * SEGMENTS }, (_, i) => {
  const a = Math.floor(i / SEGMENTS) * (SEGMENTS + 1) + (i % SEGMENTS);
  const b = a + SEGMENTS + 1;
  return [a, a + 1, b, b, a + 1, b + 1];
}).flat();

function createGeometry(order: number, pixel: number) {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++)
    for (let j = 0; j <= SEGMENTS; j++) {
      const [ne, nw] = [i / SEGMENTS, j / SEGMENTS];
      positions.push(...pixcoord2VecNest(2 ** order, pixel, ne, nw));
      // HiPS 图像的列沿西北方向、行沿东北方向，已用亮星位置验证
      uvs.push(nw, ne);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** 已加载的瓦片。低级瓦片先画，高级瓦片淡入覆盖其上。 */
export class SurveyTile {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly texture: Texture;
  private readonly loadedAt = performance.now();

  constructor(order: number, pixel: number, image: ImageBitmap, shared: SkyUniforms) {
    this.texture = new Texture(image);
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.anisotropy = 4;
    this.texture.needsUpdate = true;
    this.mesh = new Mesh(
      createGeometry(order, pixel),
      new ShaderMaterial({
        glslVersion: GLSL3,
        defines: { STRETCH: STRETCH.toFixed(3) },
        vertexShader: `${GLSL.atmosphere}\n${vertexShader}`,
        fragmentShader,
        uniforms: {
          ...shared,
          map: { value: this.texture },
          opacity: { value: 0 },
          zeroPoint: { value: ZERO_POINT },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  /** 返回 true 表示仍在淡入 */
  update(now: number, weight: number) {
    const progress = Math.min(1, (now - this.loadedAt) / FADE_MS);
    this.mesh.material.uniforms.opacity.value = progress * weight;
    return progress < 1;
  }

  dispose() {
    (this.texture.image as ImageBitmap).close();
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
