import { toHorizontal } from '../astro/horizontal.ts';
import { angleBetween, type Vec3 } from '../math/vec3.ts';
import type { CameraSetup } from '../optics/camera.ts';
import { ndcToDirection, type ViewFrame } from '../optics/projection.ts';
import type { CameraSettings } from '../photometry/exposure.ts';
import { illuminanceToMagnitude } from '../photometry/units.ts';
import { thresholdIlluminance } from '../photometry/vision.ts';
import { type Skyline, skylineAltitude } from '../terrain/skyline.ts';
import { cameraLimit } from './camera-limit.ts';
import {
  BELTS,
  beltAreas,
  dimming,
  fluxDensity,
  layerAt,
  REFERENCE_LIMIT,
  standardArea,
} from './flux.ts';
import { lookThrough, type NightSample, SAMPLE_MS, type Stream, sectors } from './night.ts';
import type { Shower } from './showers.ts';

export const eyeLimit = (luminance: number) =>
  illuminanceToMagnitude(thresholdIlluminance(luminance));

/** 正对辐射点的流星几乎不动；角速度不低于此值，弧度每秒 */
const SLOWEST = 0.02;

/** 流星划过天空的角速度，弧度每秒；离辐射点越近越慢 */
export const angularSpeed = ({ speed }: Shower, direction: Vec3, radiant: Vec3, distance: number) =>
  Math.max(SLOWEST, (speed * Math.sin(angleBetween(direction, radiant))) / distance);

/**
 * 一名观测者每小时看到的数量：ZHR·sin h·r^(lm − 6.5)，对各处不同的极限星等取平均，
 * 并扣除山与云遮住的部分。
 */
export function eyeRate(
  sample: NightSample,
  { shower, zhr, overhead }: Stream,
  skyline: Skyline | null,
) {
  const areas = beltAreas(shower, sample.extinction);
  const around = sectors(skyline);
  let total = 0;
  BELTS.forEach(({ altitude }, i) => {
    for (const { azimuth, floor } of around) {
      if (altitude < floor) continue;
      const { luminance, passed } = lookThrough(sample, azimuth, altitude);
      total +=
        (areas[i] / around.length) * passed * shower.r ** (eyeLimit(luminance) - REFERENCE_LIMIT);
    }
  });
  return (zhr * overhead[2] * total) / standardArea(shower);
}

export interface Shot {
  view: ViewFrame;
  camera: CameraSetup;
  settings: CameraSettings;
}

/** 画面划分的格数，横与竖 */
const GRID = [12, 8];

/** 画面各处的方向及其立体角，不含地平线与山脊以下 */
function frameCells({ halfExtent: [x, y], ...view }: ViewFrame, skyline: Skyline | null) {
  const [columns, rows] = GRID;
  return Array.from({ length: columns * rows }, (_, i) => {
    const u = (((i % columns) + 0.5) / columns) * 2 - 1;
    const v = ((Math.floor(i / columns) + 0.5) / rows) * 2 - 1;
    const direction = ndcToDirection(u, v, { ...view, halfExtent: [x, y] });
    const [azimuth, altitude] = toHorizontal(direction);
    // 直线投影：面元 dx·dy 对应的立体角为 dx·dy / (1 + x² + y²)^1.5
    const solidAngle = (4 * x * y) / (columns * rows) / (1 + (u * x) ** 2 + (v * y) ** 2) ** 1.5;
    return { direction, azimuth, altitude, solidAngle };
  }).filter(
    ({ azimuth, altitude }) => altitude > (skyline ? skylineAltitude(skyline, azimuth) : 0),
  );
}

/** 一台相机持续拍摄，每小时记录到的数量 */
export function cameraRate(
  sample: NightSample,
  { shower, zhr, overhead }: Stream,
  { view, camera, settings }: Shot,
  skyline: Skyline | null,
) {
  let total = 0;
  for (const { direction, azimuth, altitude, solidAngle } of frameCells(view, skyline)) {
    const { distance, area } = layerAt(direction[2]);
    const { luminance, passed } = lookThrough(sample, azimuth, altitude);
    const speed = angularSpeed(shower, direction, overhead, distance);
    const faintest =
      cameraLimit(camera, settings, luminance, speed) -
      dimming(direction[2], distance, sample.extinction);
    total += solidAngle * area * passed * shower.r ** (faintest - REFERENCE_LIMIT);
  }
  return fluxDensity(shower, zhr) * overhead[2] * total;
}

/** 某一时刻的流星率，颗每小时 */
export interface Rate {
  timeMs: number;
  perHour: number;
}

/** 各时刻所有流星雨之和 */
export const totalRates = (
  samples: NightSample[],
  rateOf: (sample: NightSample, stream: Stream) => number,
) =>
  samples.map(
    (sample): Rate => ({
      timeMs: sample.timeMs,
      perHour: sample.streams.reduce((sum, stream) => sum + rateOf(sample, stream), 0),
    }),
  );

/** 整段时间的数量 */
export const countOf = (rates: Rate[]) =>
  rates.reduce((sum, { perHour }) => sum + perHour * (SAMPLE_MS / 3_600_000), 0);

/** 数量最多的时刻；没有流星时为 null */
export const busiest = (rates: Rate[]) =>
  rates.reduce<Rate | null>(
    (best, rate) => (rate.perHour > (best?.perHour ?? 0) ? rate : best),
    null,
  );
