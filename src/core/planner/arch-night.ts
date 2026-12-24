import { bodyDirection, celestialToHorizontal } from 'keshiki-engine/core/astro/ephemeris';
import { type Site, toHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { DAY_MS, isDark } from 'keshiki-engine/core/astro/night';
import { type Span, visibleSpans } from 'keshiki-engine/core/astro/passage';
import { airDensityRatio, applyRefraction } from 'keshiki-engine/core/astro/refraction';
import { GALACTIC_CENTER } from 'keshiki-engine/core/astro/sky-object';
import { rotate } from 'keshiki-engine/core/math/mat3';
import { RAD, type Vec3 } from 'keshiki-engine/core/math/vec3';
import { type Skyline, skylineAltitude } from 'keshiki-engine/core/terrain/skyline';
import { galacticArch } from './arch.ts';

/** 银心须高出山脊这么多，核球才完整露出；经验值 */
const RIDGE_CLEARANCE = 5 * RAD;
/** 且不低于此高度，否则大气消光过重；经验值 */
const LOWEST = 10 * RAD;
const STEP_MS = 5 * 60_000;
/** 短于此的时段拍不完一组，不推荐；经验值 */
const SHORTEST_MS = 20 * 60_000;
const YEAR_DAYS = 366;

/** 一夜之中适合拍摄银河拱桥的时段，UTC 毫秒 */
export interface ArchNight {
  /** 天已全黑、银心高出山脊的时段 */
  spans: Span[];
  /** 其中没有月光的部分 */
  moonless: Span[];
  /** 最佳时刻：优先无月，其次拱顶最低，所需张数最少、变形最小 */
  best: number | null;
}

const longEnough = ([from, to]: Span) => to - from >= SHORTEST_MS;

function conditions(site: Site, skyline: Skyline | null) {
  const airDensity = airDensityRatio(site.elevationM);
  const locate = (time: number, direction: Vec3) => {
    const horizontal = rotate(celestialToHorizontal(time, site), direction);
    const [azimuth, altitude] = toHorizontal(applyRefraction(horizontal, airDensity));
    return { altitude, ridge: skyline ? skylineAltitude(skyline, azimuth) : 0 };
  };
  return {
    isCenterClear(time: number) {
      const { altitude, ridge } = locate(time, GALACTIC_CENTER.direction);
      return altitude > Math.max(LOWEST, ridge + RIDGE_CLEARANCE);
    },
    isMoonless(time: number) {
      const { altitude, ridge } = locate(time, bodyDirection('Moon', time, site).direction);
      return altitude < ridge;
    },
  };
}

/** 当地正午 noonMs 之后一夜的推荐时段。 */
export function findArchNight(noonMs: number, site: Site, skyline: Skyline | null): ArchNight {
  const { isCenterClear, isMoonless } = conditions(site, skyline);
  const isGood = (time: number) => isDark(time, site) && isCenterClear(time);
  const spans = visibleSpans(isGood, noonMs, noonMs + DAY_MS).filter(longEnough);
  const moonless = spans.flatMap((span) => visibleSpans(isMoonless, ...span)).filter(longEnough);

  const times = (moonless.length ? moonless : spans).flatMap(([from, to]) =>
    Array.from({ length: Math.floor((to - from) / STEP_MS) + 1 }, (_, i) => from + i * STEP_MS),
  );
  const heights = times.map((time) => galacticArch(celestialToHorizontal(time, site)).altitude);
  const best = times.length ? times[heights.indexOf(Math.min(...heights))] : null;
  return { spans, moonless, best };
}

/** 此后一年内第一个有无月时段的夜晚；银心在此地升不到足够高时为 null。 */
export function nextArchNight(noonMs: number, site: Site, skyline: Skyline | null) {
  // 银心每天沿同一路径经过天空，一天之内不出现，就全年都不会出现
  const { isCenterClear } = conditions(site, skyline);
  if (visibleSpans(isCenterClear, noonMs, noonMs + DAY_MS).length === 0) return null;
  for (let day = 1; day <= YEAR_DAYS; day++) {
    const night = findArchNight(noonMs + day * DAY_MS, site, skyline);
    if (night.moonless.length) return night;
  }
  return null;
}
