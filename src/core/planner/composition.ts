import { type Site, toHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { visibleSpans } from 'keshiki-engine/core/astro/passage';
import { RAD, type Vec3 } from 'keshiki-engine/core/math/vec3';
import { cameraRate, countDuring, skyCells, totalRates } from 'keshiki-engine/core/meteors/rates';
import type { Meteor } from 'keshiki-engine/core/meteors/simulate';
import {
  type Aim,
  type CameraSetup,
  cameraView,
  contains,
  fieldOfView,
} from 'keshiki-engine/core/optics/camera';
import type { CameraSettings } from 'keshiki-engine/core/photometry/exposure';
import { type Skyline, skylineAltitude } from 'keshiki-engine/core/terrain/skyline';
import type { MeteorNight } from './meteor-night.ts';
import { aimAt, type Framing, type Segment } from './segments.ts';

export interface Gear {
  camera: CameraSetup;
  settings: CameraSettings;
}

/** 画面下方留给地景的比例 */
const FOREGROUND_SHARE = 0.2;
/** 逐一比较的方位间隔 */
const AZIMUTH_STEP = 15 * RAD;

/** 画面宽度内山脊的平均高度 */
function ridgeAcross(skyline: Skyline | null, azimuth: number, width: number) {
  if (!skyline) return 0;
  const offsets = [-0.5, -0.25, 0, 0.25, 0.5];
  const heights = offsets.map((offset) => skylineAltitude(skyline, azimuth + offset * width));
  return heights.reduce((sum, height) => sum + height, 0) / heights.length;
}

/** 朝某方位放平，使地景占画面下方的 share */
export function composeAt(
  azimuth: number,
  share: number,
  camera: CameraSetup,
  skyline: Skyline | null,
): Aim {
  const [across, up] = fieldOfView(camera);
  return { azimuth, altitude: ridgeAcross(skyline, azimuth, across) + up * (0.5 - share), roll: 0 };
}

/** 一段等流星的时间里预计拍到的数量 */
export function expectedCount(framing: Framing, night: MeteorNight, { camera, settings }: Gear) {
  const { samples, skyline, site } = night;
  const [from, to] = framing.span;
  const cellsAt = (timeMs: number) =>
    skyCells(cameraView(camera, aimAt(framing, timeMs, site)), skyline);
  // 相机不动时，画面中的天空只需划分一次
  const still = framing.guide === 'tracker' ? null : cellsAt(from);
  const rates = totalRates(samples, (sample, stream) => {
    const isNear = countDuring([{ timeMs: sample.timeMs, perHour: 1 }], from, to) > 0;
    return isNear
      ? cameraRate(sample, stream, camera, settings, still ?? cellsAt(sample.timeMs))
      : 0;
  });
  return countDuring(rates, from, to);
}

/** 带地景的构图中，整段时间拍到最多的一个 */
export function bestComposition(night: MeteorNight, gear: Gear, span = night.active): Framing {
  const candidates = Array.from(
    { length: Math.round((2 * Math.PI) / AZIMUTH_STEP) },
    (_, i): Framing => ({
      purpose: 'meteors',
      span,
      guide: 'ground',
      aim: composeAt(i * AZIMUTH_STEP, FOREGROUND_SHARE, gear.camera, night.skyline),
      tint: 0,
    }),
  );
  const counts = candidates.map((framing) => expectedCount(framing, night, gear));
  return candidates[counts.indexOf(Math.max(...counts))];
}

/** 某方向（地平坐标系）在画面内且高出山脊的各段时间 */
export function spansInFrame(
  framing: Framing,
  directionAt: (timeMs: number) => Vec3,
  camera: CameraSetup,
  site: Site,
  skyline: Skyline | null,
) {
  const isShown = (timeMs: number) => {
    const direction = directionAt(timeMs);
    const [azimuth, altitude] = toHorizontal(direction);
    return (
      altitude > (skyline ? skylineAltitude(skyline, azimuth) : 0) &&
      contains(cameraView(camera, aimAt(framing, timeMs, site)), direction)
    );
  };
  return visibleSpans(isShown, ...framing.span);
}

export interface Catch {
  meteor: Meteor;
  framing: Framing;
}

/** 按计划拍摄时，落在画面内且记录得下来的流星 */
export function meteorsCaught(
  meteors: Meteor[],
  segments: Segment[],
  camera: CameraSetup,
  site: Site,
): Catch[] {
  const framings = segments.flatMap((segment) =>
    segment.purpose === 'meteors'
      ? [{ framing: segment, still: cameraView(camera, segment.aim) }]
      : [],
  );
  return meteors.flatMap((meteor) => {
    const { timeMs, recorded, overhead } = meteor;
    const shot = framings.find(({ framing: { span } }) => timeMs >= span[0] && timeMs < span[1]);
    if (!shot || !recorded) return [];
    const { framing, still } = shot;
    const view =
      framing.guide === 'tracker' ? cameraView(camera, aimAt(framing, timeMs, site)) : still;
    return contains(view, overhead.direction) ? [{ meteor, framing }] : [];
  });
}
