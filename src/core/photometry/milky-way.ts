/**
 * 银河底图的编码：对数刻度把约三个数量级的亮度压进 8 位。
 * 相邻两级相差约 2%，叠加在夜天光上后看不出色带。
 */
export const MILKY_WAY_FLOOR = 1e-5;
export const MILKY_WAY_STRETCH = Math.log1p(4e-3 / MILKY_WAY_FLOOR);

/** 亮度（cd/m²）→ 0–1 */
export const encodeMilkyWay = (luminance: number) =>
  Math.min(1, Math.log1p(luminance / MILKY_WAY_FLOOR) / MILKY_WAY_STRETCH);

export const decodeMilkyWay = (value: number) =>
  MILKY_WAY_FLOOR * Math.expm1(value * MILKY_WAY_STRETCH);
