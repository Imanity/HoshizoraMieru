import { rotate } from '../math/mat3.ts';
import { RAD, type Vec3 } from '../math/vec3.ts';
import { type Skyline, skylineAltitude } from '../terrain/skyline.ts';
import { celestialToHorizontal } from './ephemeris.ts';
import { type Site, toHorizontal } from './horizontal.ts';
import { airDensityRatio, applyRefraction } from './refraction.ts';
import type { SkyObject } from './sky-object.ts';

const HOUR_MS = 3_600_000;
const SIDEREAL_DAY_MS = 86_164_091;
/** 升落时刻的惯例：地平大气折射按 34′ 计 */
const HORIZON_REFRACTION = (34 / 60) * RAD;
const STEP_MS = 5 * 60_000;
/** 在高处，实际的天际线可低于平直地平线，天体因此早升晚落 */
const DIP_MS = 0.5 * HOUR_MS;
/** 二分到 1 秒以内 */
const BISECTIONS = 9;

export type Span = [from: number, to: number];

/** 天体的一次东升西落。时刻为 UTC 毫秒 */
export interface Passage {
  /** 上中天，即最高的时刻 */
  transit: number;
  /** 中天时的视高度，弧度；为负则始终在地平线下 */
  highest: number;
  /** 越过平直地平线的时刻；恒显或恒隐时为 null */
  rise: number | null;
  set: number | null;
  /** 在实际天际线之上的各段时间；恒显的天体取中天前后各半天。地形未知时为 null */
  clear: Span[] | null;
}

/** 时角，弧度，向西为正，−π..π */
const hourAngle = ([east, north, up]: Vec3, latitude: number) =>
  Math.atan2(-east, up * Math.cos(latitude) - north * Math.sin(latitude));

type Visibility = (timeMs: number) => boolean;

/** 从可见的 inside 到不可见的 outside，返回最后可见的时刻 */
function crossing(visible: Visibility, inside: number, outside: number) {
  for (let i = 0; i < BISECTIONS; i++) {
    const middle = (inside + outside) / 2;
    if (visible(middle)) inside = middle;
    else outside = middle;
  }
  return inside;
}

/** 从某时刻起向前或向后，直到不再可见；半天内一直可见则为 null。 */
function lastVisible(visible: Visibility, from: number, direction: 1 | -1) {
  if (!visible(from)) return null;
  for (let elapsed = STEP_MS; elapsed <= 12 * HOUR_MS; elapsed += STEP_MS) {
    const time = from + direction * elapsed;
    if (!visible(time)) return crossing(visible, time - direction * STEP_MS, time);
  }
  return null;
}

/** 两个时刻之间可见的各段；短于步长的缺口可能漏掉 */
export function visibleSpans(visible: Visibility, from: number, to: number) {
  const spans: Span[] = [];
  let start = visible(from) ? from : null;
  for (let time = from; time < to; time += STEP_MS) {
    const next = time + STEP_MS;
    if (visible(next)) start ??= crossing(visible, next, time);
    else if (start !== null) {
      spans.push([start, crossing(visible, time, next)]);
      start = null;
    }
  }
  if (start !== null) spans.push([start, to]);
  return spans;
}

/** 此刻在地平线上时为本次升落，否则为下一次。 */
export function findPassage(
  object: SkyObject,
  timeMs: number,
  site: Site,
  skyline: Skyline | null,
): Passage {
  const airDensity = airDensityRatio(site.elevationM);
  const trueDirection = (time: number) =>
    rotate(celestialToHorizontal(time, site), object.sight(time, site).direction);
  // 日月以上边缘为准，其他天体以中心为准
  const limb = object.kind === '太阳系' ? object.sight(timeMs, site).angularRadius : 0;
  const isUp = (time: number) => Math.asin(trueDirection(time)[2]) > -(HORIZON_REFRACTION + limb);
  const apparent = (time: number) => toHorizontal(applyRefraction(trueDirection(time), airDensity));

  const now = hourAngle(trueDirection(timeMs), site.latitude);
  const ahead = isUp(timeMs) || now < 0 ? -now : 2 * Math.PI - now;
  let transit = timeMs + (ahead / (2 * Math.PI)) * SIDEREAL_DAY_MS;
  // 月亮等自身移动的天体，中天时刻需要修正几次
  for (let i = 0; i < 4; i++)
    transit -= (hourAngle(trueDirection(transit), site.latitude) / (2 * Math.PI)) * SIDEREAL_DAY_MS;

  const rise = lastVisible(isUp, transit, -1);
  const set = lastVisible(isUp, transit, 1);
  const isClear = (terrain: Skyline) => (time: number) => {
    const [azimuth, altitude] = apparent(time);
    return altitude > skylineAltitude(terrain, azimuth);
  };
  return {
    transit,
    highest: apparent(transit)[1],
    rise,
    set,
    clear:
      skyline &&
      visibleSpans(
        isClear(skyline),
        rise === null ? transit - SIDEREAL_DAY_MS / 2 : rise - DIP_MS,
        set === null ? transit + SIDEREAL_DAY_MS / 2 : set + DIP_MS,
      ),
  };
}
