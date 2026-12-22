import { fromLonLat } from '../core/math/vec3.ts';
import { colorIndexToTemperature, temperatureToLinearRgb } from '../core/photometry/star-color.ts';
import { magnitudeToIlluminance } from '../core/photometry/units.ts';

export interface StarCatalog {
  count: number;
  /** J2000 单位向量 */
  directions: Float32Array;
  /** 线性 RGB 照度，lx */
  illuminances: Float32Array;
}

/** 由 tools/build-stars.ts 生成；每条 12 字节：赤经 f32、赤纬 f32、星等×1000 i16、B−V×1000 i16，按亮度降序。 */
const RECORD_BYTES = 12;

export async function loadStars(): Promise<StarCatalog> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/stars.bin`);
  if (!response.ok) throw new Error(`星表加载失败：${response.status}`);
  const view = new DataView(await response.arrayBuffer());
  const count = view.byteLength / RECORD_BYTES;
  const directions = new Float32Array(count * 3);
  const illuminances = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const at = i * RECORD_BYTES;
    directions.set(fromLonLat(view.getFloat32(at, true), view.getFloat32(at + 4, true)), i * 3);
    const illuminance = magnitudeToIlluminance(view.getInt16(at + 8, true) / 1000);
    const color = temperatureToLinearRgb(
      colorIndexToTemperature(view.getInt16(at + 10, true) / 1000),
    );
    illuminances.set(
      color.map((c) => c * illuminance),
      i * 3,
    );
  }
  return { count, directions, illuminances };
}
