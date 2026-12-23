import { LEVEL_REACH } from '../core/terrain/ground-levels.ts';
import { analyseSnow, completeSnow, REGION_RADIUS_M, soften } from '../core/terrain/snow-line.ts';
import {
  alignSurvey,
  drapeSnow,
  type SnowSurvey,
  UNSEEN,
  visibleCells,
} from '../core/terrain/snow-survey.ts';
import type { Snow, SnowPeriod, SnowReply, SnowRequest } from './snow.ts';
import { surveySnow } from './snow-scenes.ts';
import { latestSurveys } from './snow-store.ts';

const DAY_MS = 86_400_000;
/** 往前找这么久的影像；多云的地方也大多能凑齐 */
const LOOK_BACK_MS = 45 * DAY_MS;
/** 往年同期：日期前后各这么久 */
const AROUND_MS = 12 * DAY_MS;
/** 只为比较各年时，较粗的影像已经足够，每景只需一次请求 */
const COMPARING_SPACING_M = 320;
/**
 * 影像的像素最多比地形的格子宽这么多倍。再细一档，下载量是四倍，
 * 而雪缘在格子以内本来就由地表的明暗勾出。
 */
const COARSER_THAN_CELL = 1.5;
/** 更远的地方几乎融入空气透视，只按模型推算 */
const SURVEYED_LEVELS = 5;

/** 用来分析雪线的一级：最细而又足以覆盖 REGION_RADIUS_M 的 */
const regionOf = (levels: SnowRequest['levels']) =>
  levels.findIndex(({ spacingM }) => LEVEL_REACH * spacingM >= REGION_RADIUS_M);

/** 各级地形的积雪图。分析雪线的范围内需要全部，其余只需要看得见的部分。 */
function survey({ skyline, levels, ...place }: SnowRequest, fromMs: number, toMs: number) {
  const region = regionOf(levels);
  return Promise.all(
    levels.slice(0, SURVEYED_LEVELS).map((level, i) => {
      const beyondM = i === 0 ? 0 : LEVEL_REACH * levels[i - 1].spacingM;
      const wanted = visibleCells(level, skyline, place, beyondM);
      if (i === region) markRegion(level, wanted);
      return surveySnow(level, wanted, COARSER_THAN_CELL * level.spacingM, fromMs, toMs);
    }),
  );
}

/** 标出机位四周 REGION_RADIUS_M 以内的格子 */
function markRegion({ size, spacingM }: SnowRequest['levels'][number], cells: Uint8Array) {
  const radius = REGION_RADIUS_M / spacingM;
  for (let i = 0; i < cells.length; i++)
    if (Math.hypot((i % size) - size / 2, Math.floor(i / size) - size / 2) < radius) cells[i] = 1;
  return cells;
}

/** 由积雪图推算没看清的部分，并铺到地形上。 */
function drape({ skyline, levels, ...place }: SnowRequest, surveys: SnowSurvey[]) {
  const grounds = levels.map((level, i) =>
    surveys[i] ? alignSurvey(surveys[i], level) : new Uint8Array(level.size ** 2),
  );
  const regionIndex = regionOf(levels);
  const around = markRegion(levels[regionIndex], new Uint8Array(grounds[regionIndex].length));
  const region = analyseSnow(
    levels[regionIndex],
    grounds[regionIndex].map((state, i) => (around[i] ? state : UNSEEN)),
  );
  if (!region) return null;
  const maps = levels.map((window, i) => {
    // 近处沿用周围的规律；远处自成一体，看清的太少时才借用
    const { model } = (i > regionIndex && analyseSnow(window, grounds[i])) || region;
    return { window, cover: completeSnow(window, grounds[i], model) };
  });
  const { pattern, share } = region;
  const { fromMs, toMs } = surveys[regionIndex];
  return {
    cover: maps.map(({ window, cover }) => soften(cover, window.size)),
    relief: drapeSnow(skyline, place, maps),
    pattern,
    share,
    fromMs,
    toMs,
    past: null,
  };
}

/** 往年同期：画出积雪面积居中的一年，并给出各年雪线的范围。 */
async function drapePast(request: SnowRequest, datesMs: number[]): Promise<Snow | null> {
  const region = request.levels[regionOf(request.levels)];
  const around = (dateMs: number) => [dateMs - AROUND_MS, dateMs + AROUND_MS] as const;
  const years = await Promise.all(
    datesMs.map(async (dateMs) => {
      const wanted = markRegion(region, new Uint8Array(region.size ** 2));
      const { ground } = await surveySnow(region, wanted, COMPARING_SPACING_M, ...around(dateMs));
      const analysis = analyseSnow(region, ground);
      return analysis && { ...analysis, dateMs };
    }),
  );
  const known = years.filter((year) => year !== null).sort((a, b) => a.share - b.share);
  if (known.length === 0) return null;
  const typical = known[Math.floor(known.length / 2)];
  const snow = drape(request, await survey(request, ...around(typical.dateMs)));
  const lines = known.flatMap(({ pattern }) => (pattern.kind === 'line' ? pattern.elevationM : []));
  return (
    snow && {
      ...snow,
      past: {
        years: known.length,
        lines: lines.length > 0 ? [Math.min(...lines), Math.max(...lines)] : null,
      },
    }
  );
}

async function load(request: SnowRequest, period: SnowPeriod): Promise<Snow | null> {
  switch (period.kind) {
    case 'past':
      return drapePast(request, period.datesMs);
    case 'until':
      return drape(request, await survey(request, period.toMs - LOOK_BACK_MS, period.toMs));
    case 'latest': {
      const nowMs = Date.now();
      const load = () => survey(request, nowMs - LOOK_BACK_MS, nowMs);
      return drape(request, await latestSurveys(request, load, request.keepIn));
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<SnowRequest>) => {
  let reply: SnowReply;
  try {
    reply = { snow: await load(data, data.period) };
  } catch (error) {
    reply = { error: String(error) };
  }
  const buffers = 'snow' in reply && reply.snow ? reply.snow.cover.map(({ buffer }) => buffer) : [];
  self.postMessage(reply, { transfer: buffers });
};
