import { EXTENTS, REGION } from '../core/terrain/elevation-map.ts';
import type { MapWindow } from '../core/terrain/mercator.ts';
import { analyseSnow, completeSnow } from '../core/terrain/snow-line.ts';
import {
  alignSurvey,
  drapeSnow,
  type SnowSurvey,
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

/** 与各幅高程图对应的积雪图。分析雪线的一幅需要全部，其余只需要看得见的部分。 */
function survey({ skyline, surroundings, ...place }: SnowRequest, fromMs: number, toMs: number) {
  return Promise.all(
    surroundings.map((window, i) => {
      const beyondM = i === 0 ? 0 : EXTENTS[i - 1].radiusM;
      const wanted =
        i === REGION ? everyCell(window) : visibleCells(window, skyline, place, beyondM);
      return surveySnow(window, wanted, window.spacingM, fromMs, toMs);
    }),
  );
}

const everyCell = ({ size }: MapWindow) => new Uint8Array(size ** 2).fill(1);

/** 由积雪图推算没看清的部分，并铺到浮雕上。 */
function drape({ skyline, surroundings, ...place }: SnowRequest, surveys: SnowSurvey[]) {
  const grounds = surroundings.map((window, i) => alignSurvey(surveys[i], window));
  const region = analyseSnow(surroundings[REGION], grounds[REGION]);
  if (!region) return null;
  const maps = surroundings.map((window, i) => {
    // 近处沿用周围的规律；远处自成一体，看清的太少时才借用
    const { model } = (i > REGION && analyseSnow(window, grounds[i])) || region;
    return { window, cover: completeSnow(window, grounds[i], model) };
  });
  const { pattern, share } = region;
  const { fromMs, toMs } = surveys[REGION];
  return { cover: drapeSnow(skyline, place, maps), pattern, share, fromMs, toMs, past: null };
}

/** 往年同期：画出积雪面积居中的一年，并给出各年雪线的范围。 */
async function drapePast(request: SnowRequest, datesMs: number[]): Promise<Snow | null> {
  const region = request.surroundings[REGION];
  const around = (dateMs: number) => [dateMs - AROUND_MS, dateMs + AROUND_MS] as const;
  const years = await Promise.all(
    datesMs.map(async (dateMs) => {
      const wanted = everyCell(region);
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
  self.postMessage(reply);
};
