import { celestialToHorizontal } from 'keshiki-engine/core/astro/ephemeris';
import type { Site } from 'keshiki-engine/core/astro/horizontal';
import type { Span } from 'keshiki-engine/core/astro/passage';
import { rotate, rotateInverse } from 'keshiki-engine/core/math/mat3';
import type { Vec3 } from 'keshiki-engine/core/math/vec3';
import {
  type Aim,
  aimAlong,
  type CameraSetup,
  cameraView,
} from 'keshiki-engine/core/optics/camera';

/**
 * 相机如何应对天空的转动：
 * ground 固定在三脚架上，指向与时刻无关；
 * stars 同样固定，但时段改变后重新对准原来那片星空；
 * tracker 由赤道仪带动，始终跟着星空。
 */
type Guide = 'ground' | 'stars' | 'tracker';

/** 一段时间内用同一个构图连续拍摄 */
export interface Framing {
  purpose: 'meteors' | 'foreground';
  span: Span;
  guide: Guide;
  /** 这段时间中点的指向 */
  aim: Aim;
  /** 等流星的各段的配色序号；调整顺序后颜色不变 */
  tint: number;
}

/** 拍摄整条银河拱桥作为底图，各张的指向由这段时间中点的银河位置求出 */
interface BaseMap {
  purpose: 'panorama';
  span: Span;
}

/** 拍摄计划中的一段。各段按时间排列，互不重叠 */
export type Segment = Framing | BaseMap;

/** 再短就来不及构图与试拍 */
export const SHORTEST_MS = 5 * 60_000;
/** 时段的起止取整到 5 分钟，便于执行 */
export const GRAIN_MS = 5 * 60_000;
export const snap = (timeMs: number) => Math.round(timeMs / GRAIN_MS) * GRAIN_MS;
/** 一夜之中最多几个画幅；再多则分不清颜色，换构图也过于频繁 */
export const MOST_FRAMINGS = 8;

export const middleOf = ([from, to]: Span) => (from + to) / 2;

/** 任意焦距都能得出画面的右方 */
const ANY_CAMERA: CameraSetup = {
  sensor: { widthMm: 36, heightMm: 24, megapixels: 1 },
  focalLengthMm: 50,
  portrait: false,
};

/** 某时刻对准的星空，在另一时刻的指向；折射的变化很小，不计 */
export function carry(aim: Aim, from: number, to: number, site: Site): Aim {
  const { forward, right } = cameraView(ANY_CAMERA, aim);
  const [before, after] = [from, to].map((timeMs) => celestialToHorizontal(timeMs, site));
  const move = (direction: Vec3) => rotate(after, rotateInverse(before, direction));
  return aimAlong(move(forward), move(right));
}

const clampTo = ([from, to]: Span, timeMs: number) => Math.min(to, Math.max(from, timeMs));

/** 某时刻相机的指向；不在这段时间内时，取最近的一端 */
export const aimAt = ({ span, guide, aim }: Framing, timeMs: number, site: Site) =>
  guide === 'tracker' ? carry(aim, middleOf(span), clampTo(span, timeMs), site) : aim;

/** 改变构图，使相机在 timeMs 时朝向 aim */
export const reaim = (framing: Framing, aim: Aim, timeMs: number, site: Site): Framing => ({
  ...framing,
  aim:
    framing.guide === 'tracker'
      ? carry(aim, clampTo(framing.span, timeMs), middleOf(framing.span), site)
      : aim,
});

/** 改变时段。对准星空的构图随之转向，使中点时刻仍是原来那片天空 */
function retime(segment: Segment, span: Span, site: Site): Segment {
  if (segment.purpose === 'panorama' || segment.guide === 'ground') return { ...segment, span };
  const carried = carry(segment.aim, middleOf(segment.span), middleOf(span), site);
  const roll = segment.guide === 'tracker' ? carried.roll : segment.aim.roll;
  return { ...segment, span, aim: { ...carried, roll } };
}

const isAdjacent = (before: Segment | undefined, after: Segment | undefined) =>
  before !== undefined && after !== undefined && before.span[1] === after.span[0];

const replace = (segments: Segment[], changes: Record<number, Segment>) =>
  segments.map((segment, i) => changes[i] ?? segment);

/**
 * 把第 index 段的起点（edge 为 0）或终点（1）移到 timeMs。
 * 相接的邻段随之伸缩；不相接时最多移到邻段或 limits 为止。
 */
export function moveEdge(
  segments: Segment[],
  index: number,
  edge: 0 | 1,
  timeMs: number,
  limits: Span,
  site: Site,
): Segment[] {
  // 相接处只有一条边界，统一按前一段的终点处理
  if (edge === 0 && isAdjacent(segments[index - 1], segments[index]))
    return moveEdge(segments, index - 1, 1, timeMs, limits, site);
  const { span } = segments[index];
  const other = index + (edge ? 1 : -1);
  const neighbour: Segment | undefined = segments[other];
  const joined = edge === 1 && isAdjacent(segments[index], neighbour);
  const [low, high] = edge
    ? [
        span[0] + SHORTEST_MS,
        joined ? neighbour.span[1] - SHORTEST_MS : (neighbour?.span[0] ?? limits[1]),
      ]
    : [neighbour?.span[1] ?? limits[0], span[1] - SHORTEST_MS];
  const time = Math.max(low, Math.min(high, timeMs));
  return replace(segments, {
    [index]: retime(segments[index], edge ? [span[0], time] : [time, span[1]], site),
    ...(joined ? { [other]: retime(neighbour, [time, neighbour.span[1]], site) } : {}),
  });
}

/** 与后一段交换先后，各自的时长与两段之间的空隙不变 */
export function swapWithNext(segments: Segment[], index: number, site: Site): Segment[] {
  const [first, second] = [segments[index], segments[index + 1]];
  if (!second) return segments;
  const [start, end] = [first.span[0], second.span[1]];
  return replace(segments, {
    [index]: retime(second, [start, start + second.span[1] - second.span[0]], site),
    [index + 1]: retime(first, [end - (first.span[1] - first.span[0]), end], site),
  });
}

/** 删去一段，时间并入相接的等流星的一段；至少保留一段 */
export function removeSegment(segments: Segment[], index: number, site: Site): Segment[] {
  if (segments.length < 2) return segments;
  const { span } = segments[index];
  const [before, after] = [segments[index - 1], segments[index + 1]];
  const takes = (other: Segment | undefined, joined: boolean) =>
    joined && other?.purpose === 'meteors';
  const heir = takes(before, isAdjacent(before, segments[index]))
    ? { [index - 1]: retime(before, [before.span[0], span[1]], site) }
    : takes(after, isAdjacent(segments[index], after))
      ? { [index + 1]: retime(after, [span[0], after.span[1]], site) }
      : {};
  return replace(segments, heir).filter((_, i) => i !== index);
}

/** 尚未使用的最小配色序号 */
function nextTint(segments: Segment[]) {
  const used = new Set(segments.map((segment) => 'tint' in segment && segment.tint));
  let tint = 0;
  while (used.has(tint)) tint++;
  return tint;
}

/** 能否在 timeMs 处拆分：两侧都不太短，画幅也不太多 */
export function canSplit(segments: Segment[], index: number, timeMs: number) {
  const { purpose, span } = segments[index];
  return (
    purpose === 'meteors' &&
    timeMs >= span[0] + SHORTEST_MS &&
    timeMs <= span[1] - SHORTEST_MS &&
    segments.filter((segment) => segment.purpose === 'meteors').length < MOST_FRAMINGS
  );
}

/** 在 timeMs 处把等流星的一段分成两段，之后可分别改变构图；不能拆分时不变 */
export function splitSegment(segments: Segment[], index: number, timeMs: number, site: Site) {
  if (!canSplit(segments, index, timeMs)) return segments;
  const segment = segments[index];
  const [from, to] = segment.span;
  const rest = { ...retime(segment, [timeMs, to], site), tint: nextTint(segments) };
  return segments.toSpliced(index, 1, retime(segment, [from, timeMs], site), rest);
}

/** 此刻所在的一段；空档中为下一段，全部结束后为最后一段 */
export function segmentAt(segments: Segment[], timeMs: number) {
  const index = segments.findIndex(({ span }) => timeMs < span[1]);
  return index < 0 ? segments.length - 1 : index;
}
