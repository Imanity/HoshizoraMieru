import { wrapAngle } from '../core/math/vec3.ts';

export const CLOUD_IMAGERY_CREDIT = {
  text: 'NASA GIBS（Himawari、GOES）',
  url: 'https://earthdata.nasa.gov/gibs',
};

const ROOT = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const TIMEOUT_MS = 15_000;

/** 静止卫星的红外云图；星下点经度，弧度 */
const SATELLITES = [
  { id: 'Himawari_AHI', name: 'Himawari', longitude: 2.4557 },
  { id: 'GOES-West_ABI', name: 'GOES-West', longitude: -2.3911 },
  { id: 'GOES-East_ABI', name: 'GOES-East', longitude: -1.3125 },
];
/** 距星下点经度超过此值时，画面已严重变形 */
const REACH = 1.1;

export interface CloudImagery {
  tiles: string;
  maxZoom: number;
  satellite: string;
  /** 拍摄时间，UTC 毫秒 */
  timeMs: number;
}

/** 最新的红外云图；所在经度没有卫星覆盖时为 null，例如欧洲与非洲。 */
export async function latestCloudImagery(longitude: number): Promise<CloudImagery | null> {
  const distance = (satellite: (typeof SATELLITES)[number]) =>
    Math.abs(wrapAngle(longitude - satellite.longitude));
  const nearest = SATELLITES.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  if (distance(nearest) > REACH) return null;
  const layer = `${ROOT}/${nearest.id}_Band13_Clean_Infrared/default`;
  const grid = 'GoogleMapsCompatible_Level6';
  const response = await fetch(`${layer}/default/${grid}/0/0/0.png`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const time = response.headers.get('layer-time-actual');
  if (!response.ok || !time) throw new Error(`卫星云图加载失败：${response.status}`);
  return {
    tiles: `${layer}/${time}/${grid}/{z}/{y}/{x}.png`,
    maxZoom: 6,
    satellite: nearest.name,
    timeMs: Date.parse(time),
  };
}
