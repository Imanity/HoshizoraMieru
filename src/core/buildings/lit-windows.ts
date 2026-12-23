import { fromHorizontal, toHorizontal } from '../astro/horizontal.ts';
import { project, toViewSpace, type ViewFrame, viewRadius } from '../optics/projection.ts';
import { groundDistanceAt, type Skyline } from '../terrain/skyline.ts';
import { litGlass } from './lamps.ts';
import { COLUMN_WIDTH, columnAt, type Silhouette } from './silhouette.ts';

/** 画面中每列建筑由下至上取几处；左右至少取几列 */
const ROWS = 6;
const LEAST_COLUMNS = 48;
/** 靠近画面边缘的这一段逐渐计入，转动视线时才不会忽明忽暗 */
const EDGE = 0.15;

/** 画面左右各跨过多少方位角；望向天顶时为半圈 */
function azimuthReach(altitude: number, radius: number) {
  if (Math.abs(altitude) + radius >= Math.PI / 2) return Math.PI;
  return Math.asin(Math.sin(radius) / Math.cos(altitude));
}

/** 画面中亮着的窗：所占的比例与平均亮度，cd/m²，供测光；localHour 为当地时间 */
export function litWindows(
  view: ViewFrame,
  silhouette: Silhouette,
  skyline: Skyline,
  localHour: number,
) {
  const { k, halfExtent } = view;
  const [curtain, windows] = [litGlass(localHour, true), litGlass(localHour, false)];
  const [middle, altitude] = toHorizontal(view.forward);
  const radius = viewRadius(view);
  const reach = azimuthReach(altitude, radius);
  const width = Math.min(COLUMN_WIDTH, (2 * reach) / LEAST_COLUMNS);
  let [area, light] = [0, 0];
  for (let azimuth = middle - reach + width / 2; azimuth < middle + reach; azimuth += width) {
    const column = columnAt(azimuth);
    const bottom = Math.max(silhouette.bottoms[column], altitude - radius);
    const height = Math.min(silhouette.tops[column], altitude + radius) - bottom;
    if (height <= 0) continue;
    const { share, luminance } = silhouette.curtains[column] ? curtain : windows;
    for (let row = 0; row < ROWS; row++) {
      const at = bottom + ((row + 0.5) / ROWS) * height;
      // 被近处的山坡挡住
      if (groundDistanceAt(skyline, azimuth, at) < silhouette.distances[column]) continue;
      const seen = toViewSpace(fromHorizontal(azimuth, at), view);
      const plane = project(seen, k);
      if (!plane) continue;
      const [x, y] = plane.map((value, i) => (1 - Math.abs(value) / halfExtent[i]) / EDGE);
      const inside = Math.min(1, Math.max(0, x)) * Math.min(1, Math.max(0, y));
      // 单位立体角在投影平面上所占的面积：径向与切向放大率之积
      const scale = (1 + k * seen[2]) / (k + seen[2]) ** 3;
      const lit = width * Math.cos(at) * (height / ROWS) * scale * inside * share;
      area += lit;
      light += lit * luminance;
    }
  }
  return {
    share: area / (4 * halfExtent[0] * halfExtent[1]),
    luminance: area > 0 ? light / area : 0,
  };
}
