import { type ConstellationRow, toFigure } from '../core/astro/constellations.ts';

/** 星座连线，由 tools/build-constellations.ts 生成。 */
export async function loadConstellations() {
  const response = await fetch(`${import.meta.env.BASE_URL}data/constellations.json`);
  if (!response.ok) throw new Error(`星座数据加载失败：${response.status}`);
  return ((await response.json()) as ConstellationRow[]).map(toFigure);
}
