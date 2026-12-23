import { RAD } from '../core/math/vec3.ts';
import { type MapWindow, windowAxes } from '../core/terrain/mercator.ts';
import { addScene, type SnowSurvey, UNSEEN } from '../core/terrain/snow-survey.ts';
import { utmProjection } from '../core/terrain/utm.ts';
import { type Bounds, readRaster } from './geotiff.ts';
import { type Box, findScenes, type Scene } from './sentinel.ts';

/** 看清的部分达到这一比例便不再往前找 */
const ENOUGH = 0.9;
/** 最多使用多少个拍摄日，限制下载量 */
const MAX_DAYS = 8;
/** 影像能补上的部分不足这一比例时不下载 */
const WORTHWHILE = 0.01;
/** 读取影像时四周多留的宽度，抵消两种投影间的弯曲 */
const MARGIN_M = 1_000;

/** 图中某个经纬度范围内，还需要影像的格数 */
function countMissing({ size, ground }: SnowSurvey, wanted: Uint8Array, box: Box, axes: Axes) {
  const [west, south, east, north] = box.map((degrees) => degrees * RAD);
  let missing = 0;
  axes.latitudes.forEach((latitude, y) => {
    if (latitude < south || latitude > north) return;
    axes.longitudes.forEach((longitude, x) => {
      const i = y * size + x;
      if (longitude >= west && longitude <= east && wanted[i] && ground[i] === UNSEEN) missing++;
    });
  });
  return missing;
}

type Axes = ReturnType<typeof windowAxes>;
type Project = ReturnType<typeof utmProjection>;

function boundsOf({ latitudes, longitudes }: Axes, project: Project): Bounds {
  const corners = [latitudes[0], latitudes[latitudes.length - 1]].flatMap((latitude) =>
    [longitudes[0], longitudes[longitudes.length - 1]].map((longitude) =>
      project(latitude, longitude),
    ),
  );
  const [east, north] = [0, 1].map((axis) => corners.map((corner) => corner[axis]));
  return {
    westM: Math.min(...east) - MARGIN_M,
    eastM: Math.max(...east) + MARGIN_M,
    southM: Math.min(...north) - MARGIN_M,
    northM: Math.max(...north) + MARGIN_M,
  };
}

/** 由新到旧，同一天的归在一起 */
function byDay(scenes: Scene[]) {
  const days = new Map<number, Scene[]>();
  for (const scene of scenes) days.set(scene.dayMs, [...(days.get(scene.dayMs) ?? []), scene]);
  return days;
}

/**
 * 拼出一幅积雪图：从 toMs 逐日往前，每格取最近一次看清时的状态。
 * wanted 标出需要的格子；影像的分辨率不粗于 spacingM。
 */
export async function surveySnow(
  window: MapWindow,
  wanted: Uint8Array,
  spacingM: number,
  fromMs: number,
  toMs: number,
): Promise<SnowSurvey> {
  const { zoom, left, top, size } = window;
  const survey = {
    zoom,
    left,
    top,
    size,
    ground: new Uint8Array(size * size),
    fromMs: toMs,
    toMs: fromMs,
  };
  const axes = windowAxes(window);
  const degrees = (values: Float64Array) => [values[0], values[size - 1]].map((v) => v / RAD);
  const [[west, east], [north, south]] = [degrees(axes.longitudes), degrees(axes.latitudes)];
  const needed = wanted.reduce((sum, value) => sum + value, 0);
  if (needed === 0) return survey;

  let [seen, days] = [0, 0];
  for (const [dayMs, scenes] of byDay(await findScenes([west, south, east, north], fromMs, toMs))) {
    const useful = scenes.filter(
      ({ bbox }) => countMissing(survey, wanted, bbox, axes) > WORTHWHILE * needed,
    );
    if (useful.length === 0) continue;
    const before = seen;
    const rasters = await Promise.all(
      useful.map(async ({ url, zone, south: isSouth }) => {
        const project = utmProjection(zone, isSouth);
        return { project, raster: await readRaster(url, spacingM, boundsOf(axes, project)) };
      }),
    );
    for (const { raster, project } of rasters)
      if (raster) seen += addScene(survey, wanted, raster, project);
    if (seen - before > WORTHWHILE * needed) {
      survey.fromMs = Math.min(survey.fromMs, dayMs);
      survey.toMs = Math.max(survey.toMs, dayMs);
    }
    if (seen > ENOUGH * needed || ++days === MAX_DAYS) break;
  }
  return survey;
}
