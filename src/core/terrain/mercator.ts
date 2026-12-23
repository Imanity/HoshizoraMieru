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

/** 墨卡托地图上的一块正方形区域，坐标为 zoom 级的像素；级数不必是整数 */
export interface MapWindow {
  zoom: number;
  left: number;
  top: number;
  /** 边长，像素 */
  size: number;
}

/** 以某点为中心、覆盖 radiusM 的区域，每格对应地面 spacingM。 */
export function windowAround(
  latitude: number,
  longitude: number,
  radiusM: number,
  spacingM: number,
): MapWindow {
  const zoom = Math.log2(metersPerPixel(latitude, 0) / spacingM);
  const [x, y] = toPixel(latitude, longitude, zoom);
  const half = Math.ceil(radiusM / spacingM);
  return { zoom, left: Math.floor(x) - half, top: Math.floor(y) - half, size: 2 * half };
}

/** 各列中心的经度与各行中心的纬度，弧度 */
export function windowAxes({ zoom, left, top, size }: MapWindow) {
  const world = TERRAIN_TILE_SIZE * 2 ** zoom;
  const axis = (convert: (i: number) => number) =>
    Float64Array.from({ length: size }, (_, i) => convert(i + 0.5));
  return {
    longitudes: axis((i) => ((left + i) / world - 0.5) * 2 * Math.PI),
    latitudes: axis((i) => Math.atan(Math.sinh((0.5 - (top + i) / world) * 2 * Math.PI))),
  };
}
