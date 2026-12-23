import { smoothstep } from '../math/smoothstep.ts';

/** 住宅层高约 2.8–3 m，办公楼约 3.6–4.2 m，取其间 */
export const FLOOR_M = 3.3;

/**
 * 没有高度时按占地面积估计：[面积上限 m²，城市中的高度，小镇中的高度]，米。
 * 取自 2026-11 的数据中标有高度或层数者的中位数：城市为内地九城中心 6 km 见方内的 10369 栋，
 * 小镇为河口湖、轻井泽、高山、日光、箱根、富良野、丽江、大理、香格里拉、理塘各自中位数的中位数。
 * 标注者偏爱高楼，因此可能偏高。
 */
const TYPICAL_HEIGHTS: [areaM2: number, cityM: number, townM: number][] = [
  [200, 7, 7],
  [400, 17, 8],
  [800, 23, 10],
  [1500, 26, 13],
  [3000, 40, 12],
  [Number.POSITIVE_INFINITY, 22, 15],
];

/** 估计的高度上下浮动的比例：全都一样高，远看是一块平板 */
const SPREAD = 0.25;

/** 是城市还是小镇，由大块占地的建筑所占的比例判断；平方米 */
const LARGE_M2 = 400;
const SHED_M2 = 50;
/**
 * 上述比例：日本的小镇与大理不到一成，丽江、理塘、阳朔 15%–18%，
 * 上海、北京、青岛、杭州、西安、大同为 31%–45%。
 */
const TOWN_TO_CITY = [0.1, 0.35] as const;

/** 由四周每栋建筑的占地面积判断像不像城市，0–1 */
export function cityLikeness(areasM2: number[]) {
  const houses = areasM2.filter((area) => area >= SHED_M2);
  const large = houses.filter((area) => area >= LARGE_M2);
  return smoothstep(...TOWN_TO_CITY, large.length / Math.max(1, houses.length));
}

/** city 为像不像城市，0–1；seed 为 0–1，同一栋楼始终相同 */
export function guessHeight(areaM2: number, city: number, seed: number) {
  const [, cityM, townM] = TYPICAL_HEIGHTS.find(([limit]) => areaM2 < limit) ?? TYPICAL_HEIGHTS[0];
  return (townM + city * (cityM - townM)) * (1 + SPREAD * (2 * seed - 1));
}

export interface HeightTags {
  height?: number;
  num_floors?: number;
  min_height?: number;
  min_floor?: number;
}

/** 有依据的高度，由地面算起；没有标注时为 null */
export const statedHeight = ({ height, num_floors }: HeightTags) =>
  height || (num_floors ? num_floors * FLOOR_M : null);

/** 悬空部件的底面离地的高度 */
export const statedBottom = ({ min_height, min_floor }: HeightTags) =>
  min_height ?? (min_floor ?? 0) * FLOOR_M;
