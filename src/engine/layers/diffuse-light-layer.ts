import {
  CustomBlending,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  OneFactor,
  RedFormat,
  type Texture,
} from 'three';
import { ECLIPTIC } from '../../core/astro/ecliptic.ts';
import { rotate } from '../../core/math/mat3.ts';
import { toLonLat } from '../../core/math/vec3.ts';
import { MILKY_WAY_FLOOR, MILKY_WAY_STRETCH } from '../../core/photometry/milky-way.ts';
import {
  ZODIACAL_LATITUDES,
  ZODIACAL_LONGITUDES,
  ZODIACAL_LUMINANCE,
} from '../../core/photometry/zodiacal-light.ts';
import { type FrameState, RENDER_ORDER, type SkyLayer } from '../frame.ts';
import { createFullscreenMesh } from '../fullscreen.ts';
import diffuseLight from '../shaders/diffuse-light.frag.glsl?raw';
import zodiacalLight from '../shaders/zodiacal-light.glsl?raw';
import { GLSL, type SkyUniforms, setRows } from '../sky-uniforms.ts';
import { loadMapTexture, placeholder } from './map-texture.ts';

/** 贴图到达后淡入，避免银河突然出现 */
const FADE_MS = 800;

/** 存自然对数，插值更准确，也避免半精度下溢 */
export function createZodiacalTable() {
  const data = Uint16Array.from(ZODIACAL_LUMINANCE, (value) =>
    DataUtils.toHalfFloat(Math.log(value)),
  );
  const [columns, rows] = [ZODIACAL_LATITUDES.length, ZODIACAL_LONGITUDES.length];
  const texture = new DataTexture(data, columns, rows, RedFormat, HalfFloatType);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.unpackAlignment = 2;
  texture.needsUpdate = true;
  return texture;
}

/** 大气外的弥散光：银河（未单独绘制的恒星之和）与黄道光。不随缩放淡出，见 D12。 */
export class DiffuseLightLayer implements SkyLayer {
  readonly pass = 'celestial';
  readonly object;
  private loadedAt: number | null = null;
  private disposed = false;

  constructor(shared: SkyUniforms, invalidate: () => void) {
    this.object = createFullscreenMesh({
      defines: {
        MILKY_WAY_FLOOR: MILKY_WAY_FLOOR.toExponential(6),
        MILKY_WAY_STRETCH: MILKY_WAY_STRETCH.toFixed(6),
      },
      fragmentShader: `${GLSL.constants}\n${GLSL.view}\n${GLSL.atmosphere}\n${zodiacalLight}\n${diffuseLight}`,
      uniforms: {
        ...shared,
        milkyWay: { value: placeholder([0, 0, 0]) as Texture },
        milkyWayWeight: { value: 0 },
        zodiacalTable: { value: createZodiacalTable() },
        ecliptic: { value: setRows(new Matrix3(), ECLIPTIC) },
        sunLongitude: { value: 0 },
      },
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      transparent: true,
    });
    this.object.renderOrder = RENDER_ORDER.diffuseLight;
    void this.load(invalidate);
  }

  private async load(invalidate: () => void) {
    try {
      const texture = await loadMapTexture('milky-way.jpg');
      if (this.disposed) return texture.dispose();
      this.object.material.uniforms.milkyWay.value.dispose();
      this.object.material.uniforms.milkyWay.value = texture;
      this.loadedAt = performance.now();
      invalidate();
    } catch (error) {
      console.warn('银河底图加载失败，只显示恒星', error);
    }
  }

  update({ bodies, layers, now }: FrameState) {
    const { uniforms } = this.object.material;
    const progress = this.loadedAt === null ? 0 : Math.min(1, (now - this.loadedAt) / FADE_MS);
    uniforms.milkyWayWeight.value = layers.milkyWay ? Math.max(0, progress) : 0;
    uniforms.sunLongitude.value = toLonLat(rotate(ECLIPTIC, bodies.Sun.direction))[0];
    return this.loadedAt !== null && progress < 1;
  }

  dispose() {
    this.disposed = true;
    this.object.material.uniforms.milkyWay.value.dispose();
    this.object.material.uniforms.zodiacalTable.value.dispose();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
