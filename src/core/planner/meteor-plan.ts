import { bodyAltitude } from 'keshiki-engine/core/astro/night';
import { visibleSpans } from 'keshiki-engine/core/astro/passage';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { type Aim, fieldOfView } from 'keshiki-engine/core/optics/camera';
import { skylineAltitude } from 'keshiki-engine/core/terrain/skyline';
import type { ArchOptions } from './arch.ts';
import { bestComposition, composeAt, type Gear } from './composition.ts';
import { inward, longestSpan, type MeteorNight, radiantPosition } from './meteor-night.ts';
import { schedulePanorama } from './panorama-schedule.ts';
import { middleOf, type Segment } from './segments.ts';

/** 单机拍摄流星雨的四种方案：固定机位、赤道仪跟踪、银河拼接、鱼眼全天 */
export type Scheme = 'fixed' | 'tracked' | 'panorama' | 'fisheye';

/** 单独拍摄的前景，地景约占一半 */
const FOREGROUND_ONLY_SHARE = 0.5;
/** 等辐射点升到此高度再跟踪，此前画面的下半部分多为地面，消光也重；经验值 */
const COMFORTABLE = 20 * RAD;
/** 这样剩下的时间不足一小时，则放宽到整个活动时段，但中点时不低于此高度；经验值 */
const SHORT_MS = 3_600_000;
const LOWEST_TRACKED = 10 * RAD;
/** 蓝调时刻：地景仍有天光照亮，又不过亮，太阳高度，度；经验值 */
const BLUE_HOUR = [-8, -4] as const;
/** 正对天顶时方位无从定义 */
const ZENITH: Aim = { azimuth: 0, altitude: 89.9 * RAD, roll: 0 };

/** 跟踪辐射点所在的天区，前景在蓝调时刻单独拍摄 */
function planTracked(night: MeteorNight, gear: Gear): Segment[] {
  const { shower, site, skyline, active, noonMs } = night;
  const [, up] = fieldOfView(gear.camera);
  const isHigh = (timeMs: number) => {
    const [azimuth, altitude] = radiantPosition(shower, timeMs, site);
    const ridge = skyline ? skylineAltitude(skyline, azimuth) : 0;
    return altitude > Math.max(COMFORTABLE, ridge + up / 4);
  };
  const high = longestSpan(visibleSpans(isHigh, ...active));
  const span = high && high[1] - high[0] >= SHORT_MS ? high : active;
  const [azimuth, altitude] = radiantPosition(shower, middleOf(span), site);
  // 辐射点始终很低时，改为跟踪流星最多的天区
  const aim =
    altitude > LOWEST_TRACKED
      ? { azimuth, altitude, roll: 0 }
      : bestComposition(night, gear, span).aim;
  const isBlue = (timeMs: number) => {
    const sun = bodyAltitude('Sun', timeMs, site) / RAD;
    return sun > BLUE_HOUR[0] && sun < BLUE_HOUR[1];
  };
  const [dusk] = visibleSpans(isBlue, noonMs, night.dark[0]);
  const foreground: Segment[] = dusk
    ? [
        {
          purpose: 'foreground',
          span: inward(dusk),
          guide: 'ground',
          aim: composeAt(aim.azimuth, FOREGROUND_ONLY_SHARE, gear.camera, skyline),
          tint: 0,
        },
      ]
    : [];
  return [...foreground, { purpose: 'meteors', span, guide: 'tracker', aim, tint: 0 }];
}

/** 按方案生成拍摄计划 */
export function planMeteors(
  scheme: Scheme,
  night: MeteorNight,
  gear: Gear,
  arch: ArchOptions,
): Segment[] {
  if (scheme === 'fixed') return [bestComposition(night, gear)];
  if (scheme === 'tracked') return planTracked(night, gear);
  if (scheme === 'panorama') return schedulePanorama(night, gear, arch);
  return [{ purpose: 'meteors', span: night.active, guide: 'ground', aim: ZENITH, tint: 0 }];
}
