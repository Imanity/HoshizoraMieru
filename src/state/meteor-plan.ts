import { bodyDirection, celestialToHorizontal } from '../core/astro/ephemeris.ts';
import type { Site } from '../core/astro/horizontal.ts';
import { nightEvents } from '../core/astro/night.ts';
import type { Span } from '../core/astro/passage.ts';
import { GALACTIC_CENTER } from '../core/astro/sky-object.ts';
import { rotate } from '../core/math/mat3.ts';
import type { Vec3 } from '../core/math/vec3.ts';
import { memoizeLast } from '../core/memoize.ts';
import { likelyRange, UNCERTAINTY } from '../core/meteors/estimate.ts';
import type { Meteor } from '../core/meteors/simulate.ts';
import type { Aim, CameraSetup } from '../core/optics/camera.ts';
import type { CameraSettings } from '../core/photometry/exposure.ts';
import type { ArchOptions } from '../core/planner/arch.ts';
import { expectedCount, meteorsCaught, spansInFrame } from '../core/planner/composition.ts';
import type { MeteorNight } from '../core/planner/meteor-night.ts';
import { planMeteors, type Scheme } from '../core/planner/meteor-plan.ts';
import { panoramaAt } from '../core/planner/panorama-schedule.ts';
import {
  aimAt,
  carry,
  type Framing,
  middleOf,
  moveEdge,
  reaim,
  removeSegment,
  type Segment,
  segmentAt,
  snap,
  splitSegment,
  swapWithNext,
} from '../core/planner/segments.ts';
import { meteorNightOf, nightMsOf } from './night.ts';
import { type Moment, type SceneState, type ShootingPlan, siteOf, useScene } from './scene.ts';

const HOUR_MS = 3_600_000;

/** 与界面的 --warm 相同；单张、拱桥与底图的画框 */
export const WARM = '255 217 160';
/** 前景不参与等流星，用中性色 */
const NEUTRAL = '176 190 218';
/**
 * 等流星的各段。相邻两色在常见的色觉缺陷下仍可区分，已用调色板校验工具在面板底色上验证；
 * 各段另有编号，不只靠颜色。
 */
const TINTS = [
  '231 102 36',
  '0 168 136',
  '210 142 5',
  '226 77 139',
  '10 172 35',
  '152 135 239',
  '235 98 99',
  '51 140 237',
];

/** 天空中的画框与时间轴上的色带共用的颜色，RGB 分量 */
export const colorOf = (segment: Segment) => {
  if (segment.purpose === 'panorama') return WARM;
  return segment.purpose === 'foreground' ? NEUTRAL : TINTS[segment.tint % TINTS.length];
};

const mountFisheye = memoizeLast(
  (camera: CameraSetup, focalLengthMm: number): CameraSetup => ({
    ...camera,
    focalLengthMm,
    fisheye: true,
  }),
);

/** 计划所用的相机；鱼眼方案换用另一支镜头 */
export const cameraOf = ({ mode, scheme, camera, fisheyeMm }: ShootingPlan) =>
  mode === 'meteors' && scheme === 'fisheye' ? mountFisheye(camera, fisheyeMm) : camera;

const generate = memoizeLast(
  (
    scheme: Scheme,
    night: MeteorNight,
    camera: CameraSetup,
    settings: CameraSettings,
    arch: ArchOptions,
  ) => planMeteors(scheme, night, { camera, settings }, arch),
);
const NO_SEGMENTS: Segment[] = [];

/** 用户改动过，且仍是当时的夜晚、机位与方案 */
export function isEdited(state: SceneState) {
  const { edited, scheme } = state.plan;
  return (
    edited !== null &&
    edited.scheme === scheme &&
    edited.place === state.place &&
    edited.nightMs === nightMsOf(state)
  );
}

/** 流星雨计划的各段，按时间排列；不是流星雨计划或今晚没有流星雨时为空 */
export function segmentsOf(state: SceneState): Segment[] {
  const { plan, cameraSettings } = state;
  if (plan.mode !== 'meteors') return NO_SEGMENTS;
  if (plan.edited && isEdited(state)) return plan.edited.segments;
  const night = meteorNightOf(state);
  return night
    ? generate(plan.scheme, night, cameraOf(plan), cameraSettings, plan.arch)
    : NO_SEGMENTS;
}

/** 此刻的一段；没有计划时为 null */
export function currentSegment(state: SceneState): Segment | null {
  const segments = segmentsOf(state);
  return segments[segmentAt(segments, state.timeMs)] ?? null;
}

const windowOf = memoizeLast(({ noonMs, dark, site }: MeteorNight): Span => {
  const { sunset, sunrise } = nightEvents(noonMs, site);
  return [sunset ?? dark[0] - HOUR_MS, sunrise ?? dark[1] + HOUR_MS];
});

/** 可以安排拍摄的时间：日落到日出，极昼极夜前后为天黑的时段前后各一小时。没有计划时为 null */
export function planningWindow(state: SceneState): Span | null {
  const night = segmentsOf(state).length > 0 && meteorNightOf(state);
  return night ? windowOf(night) : null;
}

/** 用户的改动：以现有的计划为底，此后不再自动更新 */
function editSegments(change: (segments: Segment[], site: Site, limits: Span) => Segment[]) {
  const state = useScene.getState();
  const { place, plan } = state;
  const before = segmentsOf(state);
  const limits = planningWindow(state);
  if (!limits) return;
  const segments = change(before, siteOf(state), limits);
  if (segments === before) return;
  const edited = { nightMs: nightMsOf(state), place, scheme: plan.scheme, segments };
  useScene.setState({ plan: { ...plan, edited } });
}

/** 移动第 index 段的起点（0）或终点（1），取整到 5 分钟 */
export const moveSegmentEdge = (index: number, edge: 0 | 1, timeMs: number) =>
  editSegments((segments, site, limits) =>
    snap(timeMs) === segments[index].span[edge]
      ? segments
      : moveEdge(segments, index, edge, snap(timeMs), limits, site),
  );

/** 与后一段交换先后 */
export const swapSegments = (index: number) =>
  editSegments((segments, site) => swapWithNext(segments, index, site));

export const deleteSegment = (index: number) =>
  editSegments((segments, site) => removeSegment(segments, index, site));

/** 在此刻把第 index 段分成两段 */
export const splitNow = (index: number) =>
  editSegments((segments, site) =>
    splitSegment(segments, index, snap(useScene.getState().timeMs), site),
  );

/** 放弃改动 */
export const restorePlan = () =>
  useScene.setState(({ plan }) => ({ plan: { ...plan, edited: null } }));

/** 调整此刻一段的构图；不在等流星或拍前景时返回 false */
export function reaimCurrent(aim: Aim) {
  const state = useScene.getState();
  const current = currentSegment(state);
  if (!current || current.purpose === 'panorama') return false;
  editSegments((segments, site) =>
    segments.map((segment) =>
      segment === current ? reaim(current, aim, state.timeMs, site) : segment,
    ),
  );
  return true;
}

const solveBaseMap = memoizeLast(
  (
    timeMs: number,
    place: Moment['place'],
    terrain: Moment['terrain'],
    camera: CameraSetup,
    options: ArchOptions,
  ) => panoramaAt(timeMs, siteOf({ place, terrain }), terrain.skyline, camera, options),
);

/** 底图各张的拼接方案 */
export const baseMapOf = ({ place, terrain, plan }: SceneState, segment: Segment) =>
  solveBaseMap(middleOf(segment.span), place, terrain, cameraOf(plan), plan.arch);

/** 天空中要画出的各张画框 */
export interface PlannedShots {
  aims: Aim[];
  /** 正在查看的一张 */
  selected: number;
  /** 各张的颜色，RGB 分量 */
  colors: string[];
  /** 画框中央的编号 */
  labels: string[];
  /** 各张接连拍完，值得画出云台的路线 */
  route: boolean;
}

/** 同一种颜色、按拍摄顺序编号的一组，接连拍完 */
export const numbered = (aims: Aim[], selected: number): PlannedShots => ({
  aims,
  selected,
  colors: aims.map(() => WARM),
  labels: aims.map((_, i) => String(i + 1)),
  route: true,
});

/** 各段的编号：等流星的画幅依次编号，底图与前景各用一个字 */
export function labelsOf(segments: Segment[]) {
  let count = 0;
  return segments.map(({ purpose }) => {
    if (purpose === 'panorama') return '底';
    return purpose === 'foreground' ? '景' : String(++count);
  });
}

/**
 * 拍底图时为其中各张，由时间推算拍到第几张；其余时候为各段的构图。
 * 堆栈对齐星空时，其他各段画在它们所拍的那片星空此刻的位置，与拍到的流星重合。
 */
export function meteorShots(state: SceneState): PlannedShots | null {
  const { timeMs, meteorAlignment } = state;
  const segments = segmentsOf(state);
  const current = currentSegment(state);
  if (!current) return null;
  if (current.purpose === 'panorama') {
    const { tiles } = baseMapOf(state, current);
    const [from, to] = current.span;
    const progress = Math.floor(((timeMs - from) / (to - from)) * tiles.length);
    return numbered(tiles, Math.min(tiles.length - 1, Math.max(0, progress)));
  }
  const framings = segments.filter((segment) => segment.purpose !== 'panorama');
  const site = siteOf(state);
  const aimNow = (framing: Framing) =>
    framing === current || framing.purpose === 'foreground' || meteorAlignment === 'ground'
      ? aimAt(framing, timeMs, site)
      : carry(framing.aim, middleOf(framing.span), timeMs, site);
  return {
    aims: framings.map(aimNow),
    selected: framings.indexOf(current),
    colors: framings.map(colorOf),
    labels: labelsOf(framings),
    route: false,
  };
}

/** 切换到第 index 张：拍底图时为其中一张，否则为该段的中点 */
export function selectMeteorShot(index: number) {
  const state = useScene.getState();
  const current = currentSegment(state);
  if (!current) return;
  if (current.purpose === 'panorama') {
    const [from, to] = current.span;
    const { length } = baseMapOf(state, current).tiles;
    useScene.setState({ timeMs: from + ((index + 0.5) / length) * (to - from), rate: 0 });
    return;
  }
  const framings = segmentsOf(state).filter((segment) => segment.purpose !== 'panorama');
  useScene.setState({ timeMs: middleOf(framings[index].span), rate: 0 });
}

/** 月亮与银心何时在画面内 */
export function sightingsIn(
  { place, terrain, plan }: Pick<SceneState, 'place' | 'terrain' | 'plan'>,
  framing: Framing,
) {
  const site = siteOf({ place, terrain });
  const spansOf = (directionAt: (timeMs: number) => Vec3) =>
    spansInFrame(
      framing,
      (timeMs) => rotate(celestialToHorizontal(timeMs, site), directionAt(timeMs)),
      cameraOf(plan),
      site,
      terrain.skyline,
    );
  return {
    moon: spansOf((timeMs) => bodyDirection('Moon', timeMs, site).direction),
    galacticCenter: spansOf(() => GALACTIC_CENTER.direction),
  };
}

const estimate = memoizeLast(
  (segments: Segment[], night: MeteorNight, camera: CameraSetup, settings: CameraSettings) => {
    const counts = segments.map((segment) =>
      segment.purpose === 'meteors' ? expectedCount(segment, night, { camera, settings }) : 0,
    );
    const range = (count: number) => likelyRange(count, UNCERTAINTY.camera);
    return {
      /** 各段的范围；不等流星的各段为 0 */
      each: counts.map(range),
      total: range(counts.reduce((sum, count) => sum + count, 0)),
    };
  },
);

/** 按计划预计拍到的数量；没有计划时为 null */
export function planEstimate(state: SceneState) {
  const night = meteorNightOf(state);
  const segments = segmentsOf(state);
  return night && segments.length > 0
    ? estimate(segments, night, cameraOf(state.plan), state.cameraSettings)
    : null;
}

const catchAll = memoizeLast(
  (
    meteors: Meteor[],
    segments: Segment[],
    camera: CameraSetup,
    place: Moment['place'],
    terrain: Moment['terrain'],
  ) => {
    const catches = meteorsCaught(meteors, segments, camera, siteOf({ place, terrain }));
    return { catches, meteors: catches.map(({ meteor }) => meteor) };
  },
);

/** 模拟的流星中，按计划能拍到的；没有在规划流星雨时为 null */
export function caughtFrom(state: SceneState, meteors: Meteor[]) {
  const segments = segmentsOf(state);
  if (!state.framing || segments.length === 0) return null;
  return catchAll(meteors, segments, cameraOf(state.plan), state.place, state.terrain);
}
