import { celestialToHorizontal } from 'keshiki-engine/core/astro/ephemeris';
import type { Site } from 'keshiki-engine/core/astro/horizontal';
import type { Span } from 'keshiki-engine/core/astro/passage';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { cameraRate, countDuring, type Rate, skyCells } from 'keshiki-engine/core/meteors/rates';
import { type Aim, type CameraSetup, cameraView } from 'keshiki-engine/core/optics/camera';
import type { Skyline } from 'keshiki-engine/core/terrain/skyline';
import {
  type ArchOptions,
  captureCost,
  galacticArch,
  lowestHorizon,
  type Panorama,
  planArch,
} from './arch.ts';
import { bestComposition, type Gear } from './composition.ts';
import type { MeteorNight } from './meteor-night.ts';
import {
  carry,
  type Framing,
  GRAIN_MS,
  MOST_FRAMINGS,
  middleOf,
  type Segment,
  snap,
} from './segments.ts';

/** 底图至少留出的时间；整组耗时较长时，留出两倍，供试拍与重拍；经验值 */
const SHORTEST_BASE_MS = 10 * 60_000;
const BASE_REPEATS = 2;
/** 每个画幅至少停留的时间；再短则换构图的次数过多，每幅也难有收获 */
const DWELL_MS = 30 * 60_000;
/** 流星率不及最好的一格，或收获不及各幅平均的这一比例时，不为它换一次构图；经验值 */
const WORTHWHILE = 0.15;
/** 对准某片天区时，画面中心低于此高度则多为地面与浓厚的大气；经验值 */
export const LOWEST_TILE = 10 * RAD;

/** 某时刻的银河拱桥拼接方案 */
export function panoramaAt(
  timeMs: number,
  site: Site,
  skyline: Skyline | null,
  camera: CameraSetup,
  options: ArchOptions,
): Panorama {
  const arch = galacticArch(celestialToHorizontal(timeMs, site));
  return planArch(arch, lowestHorizon(arch, skyline), camera, options);
}

/** 底图中的一格，随星空移动 */
interface Tile {
  aimAt(timeMs: number): Aim;
  /** 天区过低的时刻为 0 */
  rates: Rate[];
  /** 整晚的平均，颗每小时 */
  average: number;
}

/** 底图中各格的天区，整晚各时刻能拍到多少流星 */
function surveyTiles(aims: Aim[], baseMs: number, night: MeteorNight, gear: Gear): Tile[] {
  const { samples, site, skyline, active } = night;
  const { camera, settings } = gear;
  return aims.map((aim) => {
    const aimAt = (timeMs: number) => ({ ...carry(aim, baseMs, timeMs, site), roll: 0 });
    const rates = samples.map((sample): Rate => {
      const { timeMs } = sample;
      const now = aimAt(timeMs);
      if (now.altitude < LOWEST_TILE) return { timeMs, perHour: 0 };
      const cells = skyCells(cameraView(camera, now), skyline);
      const perHour = sample.streams.reduce(
        (sum, stream) => sum + cameraRate(sample, stream, camera, settings, cells),
        0,
      );
      return { timeMs, perHour };
    });
    const hours = (active[1] - active[0]) / 3_600_000;
    return { aimAt, rates, average: countDuring(rates, ...active) / hours };
  });
}

/** 除去底图占用的时间后，剩余的各段；短于一次停留的归入底图 */
function freeSpans([from, to]: Span, [start, end]: Span): { base: Span; free: Span[] } {
  if (end <= from || start >= to) return { base: [start, end], free: [[from, to]] };
  const base: Span = [
    start - from < DWELL_MS ? Math.min(start, from) : start,
    to - end < DWELL_MS ? Math.max(end, to) : end,
  ];
  const free = [
    [from, base[0]],
    [base[1], to],
  ].filter((span): span is Span => span[1] - span[0] >= DWELL_MS);
  return { base, free };
}

const lengthOf = (spans: Span[]) => spans.reduce((sum, [from, to]) => sum + to - from, 0);

/** 各格停留的时间：先保证最短停留，余下的按流星数分配 */
function allot(tiles: Tile[], available: number) {
  const total = tiles.reduce((sum, { average }) => sum + average, 0);
  const spare = available - tiles.length * DWELL_MS;
  return new Map(tiles.map((tile) => [tile, DWELL_MS + (spare * tile.average) / total]));
}

/** 依次排入各空档；空档之间按时长取最接近的分界，再拉伸到正好填满 */
function arrange(order: Tile[], lengths: Map<Tile, number>, free: Span[]) {
  let rest = order;
  return free.flatMap(([from, to], i) => {
    const isLast = i === free.length - 1;
    let count = 0;
    for (let filled = 0; count < rest.length; count++) {
      const next = lengths.get(rest[count]) ?? 0;
      if (!isLast && filled + next / 2 > to - from) break;
      filled += next;
    }
    const placed = rest.slice(0, count);
    rest = rest.slice(count);
    const total = placed.reduce((sum, tile) => sum + (lengths.get(tile) ?? 0), 0);
    let start = from;
    return placed.map((tile, j) => {
      const length = ((lengths.get(tile) ?? 0) / total) * (to - from);
      const span: Span = [start, j === placed.length - 1 ? to : snap(start + length)];
      start = span[1];
      return { tile, span };
    });
  });
}

type Placement = ReturnType<typeof arrange>[number];

/** 轮到时天区太低，尚未升起或已经落下 */
const isTooLow = ({ tile, span }: Placement) => tile.aimAt(middleOf(span)).altitude < LOWEST_TILE;

const countOf = ({ tile, span }: Placement) => countDuring(tile.rates, ...span);
const totalOf = (placements: Placement[]) =>
  placements.reduce((sum, placement) => sum + countOf(placement), 0);

/** 排法的优劣：太低的画幅越少越好，其次看拍到的总数 */
const scoreOf = (placements: Placement[]) =>
  totalOf(placements) - 1e6 * placements.filter(isTooLow).length;

/** 天区最适宜的时刻：按流星数加权的平均时间 */
const bestTime = ({ rates }: Tile) =>
  rates.reduce((sum, { timeMs, perHour }) => sum + timeMs * perHour, 0) /
  rates.reduce((sum, { perHour }) => sum + perHour, 0);

/** 先按各天区适宜的先后排列，再两两交换，直到总数不再增加 */
function bestOrder(tiles: Tile[], free: Span[]) {
  const lengths = allot(tiles, lengthOf(free));
  let order = tiles.toSorted((a, b) => bestTime(a) - bestTime(b));
  let best = arrange(order, lengths, free);
  for (let improved = true; improved; ) {
    improved = false;
    for (let i = 0; i < order.length; i++)
      for (let j = i + 1; j < order.length; j++) {
        const swapped = order.with(i, order[j]).with(j, order[i]);
        const candidate = arrange(swapped, lengths, free);
        if (scoreOf(candidate) <= scoreOf(best) + 1e-6) continue;
        [order, best, improved] = [swapped, candidate, true];
      }
  }
  return best;
}

/** 怎样排都太低，或几乎没有收获的一幅 */
function findMisfit(placements: Placement[]) {
  const least = totalOf(placements) * (WORTHWHILE / placements.length);
  return (
    placements.find(isTooLow) ??
    placements.toSorted((a, b) => countOf(a) - countOf(b)).find((each) => countOf(each) < least)
  );
}

/** 选出流星最多的几格并排好先后；有不合适的一格时，去掉它重排 */
function placeTiles(tiles: Tile[], free: Span[]): Placement[] {
  // 每多一个空档，就可能要另补一个构图
  const most = MOST_FRAMINGS + 1 - free.length;
  const room = Math.min(most, Math.floor(lengthOf(free) / DWELL_MS));
  const ranked = tiles.toSorted((a, b) => b.average - a.average);
  const chosen = ranked
    .filter(({ average }) => average > 0 && average >= WORTHWHILE * ranked[0].average)
    .slice(0, room);
  if (chosen.length === 0) return [];
  const placements = bestOrder(chosen, free);
  const misfit = findMisfit(placements);
  return misfit
    ? placeTiles(
        tiles.filter((tile) => tile !== misfit.tile),
        free,
      )
    : placements;
}

/**
 * 先在银河形态最好的时刻拍完底图，其余时间依次对准底图各格的天区等流星。
 * 天空一直在转，各格的指向取其时段中点时那片天区的位置，对齐星空后正好落在底图上。
 */
export function schedulePanorama(night: MeteorNight, gear: Gear, options: ArchOptions): Segment[] {
  const { archMs, dark, active, site, skyline } = night;
  const { tiles } = panoramaAt(archMs, site, skyline, gear.camera, options);
  const { seconds } = captureCost(tiles.length, gear.settings.shutterS);
  const length =
    Math.ceil(Math.max(SHORTEST_BASE_MS, BASE_REPEATS * seconds * 1000) / GRAIN_MS) * GRAIN_MS;
  const start = Math.max(dark[0], Math.min(dark[1] - length, snap(archMs - length / 2)));
  const { base, free } = freeSpans(active, [start, start + length]);
  const baseMs = middleOf(base);
  const { tiles: aims } = panoramaAt(baseMs, site, skyline, gear.camera, options);
  const placements = placeTiles(surveyTiles(aims, baseMs, night, gear), free);
  const framings = placements.map(
    ({ tile, span }): Framing => ({
      purpose: 'meteors',
      span,
      guide: 'stars',
      aim: tile.aimAt(middleOf(span)),
      tint: 0,
    }),
  );
  // 底图的天区都不合适的空档，改用流星最多的构图
  const fillers = free
    .filter(([from, to]) => !placements.some(({ span }) => span[0] >= from && span[1] <= to))
    .map((span) => bestComposition(night, gear, span));
  return [
    { purpose: 'panorama' as const, span: base },
    ...[...framings, ...fillers].map((framing, tint) => ({ ...framing, tint })),
  ].sort((a, b) => a.span[0] - b.span[0]);
}
