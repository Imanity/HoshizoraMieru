export const TERRAIN_TILE_SIZE = 512;
const EQUATOR_M = 40_075_016.686;

/** 经纬度（弧度）→ 某一级的全局像素坐标 */
export function toPixel(latitude: number, longitude: number, zoom: number): [number, number] {
  const size = TERRAIN_TILE_SIZE * 2 ** zoom;
  return [
    (longitude / (2 * Math.PI) + 0.5) * size,
    (0.5 - Math.asinh(Math.tan(latitude)) / (2 * Math.PI)) * size,
  ];
}

/** 某一级在该纬度处每像素对应的地面距离 */
export const metersPerPixel = (latitude: number, zoom: number) =>
  (EQUATOR_M * Math.cos(latitude)) / (TERRAIN_TILE_SIZE * 2 ** zoom);
