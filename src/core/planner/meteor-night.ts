import { celestialToHorizontal, solarLongitude } from 'keshiki-engine/core/astro/ephemeris';
import { type Site, toHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { bodyAltitude, DAY_MS, isDark } from 'keshiki-engine/core/astro/night';
import { type Span, visibleSpans } from 'keshiki-engine/core/astro/passage';
import { rotate } from 'keshiki-engine/core/math/mat3';
import { RAD } from 'keshiki-engine/core/math/vec3';
import type { NightSample } from 'keshiki-engine/core/meteors/night';
import { radiantAt, type Shower } from 'keshiki-engine/core/meteors/showers';
import type { Skyline } from 'keshiki-engine/core/terrain/skyline';
import { galacticArch } from './arch.ts';
import { findArchNight } from './arch-night.ts';
import { GRAIN_MS } from './segments.ts';

/** 天文、航海、民用暮光的界限，太阳高度，度。前一级整夜都达不到时放宽到下一级 */
const DARKNESS = [-18, -12, -6];
/** 更短的一夜不值得规划 */
const SHORTEST_NIGHT_MS = 20 * 60_000;
/** 没有无月的银心可拍时，底图选在拱顶接近此高度的时刻：低则贴着地平线，高则行数多、变形大；经验值 */
const PREFERRED_ARCH = 35 * RAD;

/** 流星雨的一夜，与器材和方案无关的条件 */
export interface MeteorNight {
  /** 今晚最强的流星雨 */
  shower: Shower;
  samples: NightSample[];
  site: Site;
  skyline: Skyline | null;
  /** 当地正午；这一夜在其后 24 小时内 */
  noonMs: number;
  /** 天黑的时段 */
  dark: Span;
  /** 天黑且辐射点已升起的时段 */
  active: Span;
  /** 银河拱桥形态最好的时刻 */
  archMs: number;
}

/** 某时刻辐射点的方位与高度 */
export function radiantPosition(shower: Shower, timeMs: number, site: Site) {
  const radiant = radiantAt(shower, solarLongitude(timeMs));
  return toHorizontal(rotate(celestialToHorizontal(timeMs, site), radiant));
}

export const inward = ([from, to]: Span): Span => [
  Math.ceil(from / GRAIN_MS) * GRAIN_MS,
  Math.floor(to / GRAIN_MS) * GRAIN_MS,
];

/** 最长的一段；都太短时为 null */
export function longestSpan(spans: Span[]) {
  const lengths = spans.map(([from, to]) => to - from);
  const longest = Math.max(0, ...lengths);
  return longest < SHORTEST_NIGHT_MS ? null : inward(spans[lengths.indexOf(longest)]);
}

/** 贡献最大的流星雨，按 ZHR·sin h 累计 */
function strongest(samples: NightSample[]) {
  const totals = new Map<Shower, number>();
  for (const { shower, zhr, overhead } of samples.flatMap(({ streams }) => streams))
    totals.set(shower, (totals.get(shower) ?? 0) + zhr * overhead[2]);
  return Array.from(totals).sort(([, a], [, b]) => b - a)[0]?.[0];
}

function bestArchTime(noonMs: number, [from, to]: Span, site: Site, skyline: Skyline | null) {
  const { best, moonless } = findArchNight(noonMs, site, skyline);
  if (best !== null && moonless.length > 0) return Math.min(to, Math.max(from, best));
  const penalty = (timeMs: number) => {
    const { altitude } = galacticArch(celestialToHorizontal(timeMs, site));
    // 有月光的时刻一律排在后面
    const moonlight = bodyAltitude('Moon', timeMs, site) > 0 ? Math.PI : 0;
    return moonlight + Math.abs(altitude - PREFERRED_ARCH);
  };
  const times = Array.from(
    { length: Math.floor((to - from) / GRAIN_MS) + 1 },
    (_, i) => from + i * GRAIN_MS,
  );
  const penalties = times.map(penalty);
  return times[penalties.indexOf(Math.min(...penalties))];
}

/** 归纳一夜的条件；没有流星雨，或整夜不黑时为 null。samples 为当地正午 noonMs 之后一天的采样 */
export function meteorNight(
  samples: NightSample[],
  noonMs: number,
  site: Site,
  skyline: Skyline | null,
): MeteorNight | null {
  const shower = strongest(samples);
  if (!shower) return null;
  const spansWhere = (isGood: (timeMs: number) => boolean) =>
    longestSpan(visibleSpans(isGood, noonMs, noonMs + DAY_MS));
  const isUp = (timeMs: number) => radiantPosition(shower, timeMs, site)[1] > 0;
  for (const limit of DARKNESS) {
    const dark = spansWhere((timeMs) => isDark(timeMs, site, limit));
    const active = dark && spansWhere((timeMs) => isDark(timeMs, site, limit) && isUp(timeMs));
    if (!active) continue;
    const archMs = bestArchTime(noonMs, dark, site, skyline);
    return { shower, samples, site, skyline, noonMs, dark, active, archMs };
  }
  return null;
}
