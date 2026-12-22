import { create } from 'zustand';
import { celestialToHorizontal } from '../core/astro/ephemeris.ts';
import { type Site, toHorizontal } from '../core/astro/horizontal.ts';
import { airDensityRatio, applyRefraction } from '../core/astro/refraction.ts';
import { rotate } from '../core/math/mat3.ts';
import { RAD, type Vec3 } from '../core/math/vec3.ts';
import type { CameraSettings } from '../core/photometry/exposure.ts';
import type { Skyline } from '../core/terrain/skyline.ts';

export interface SkyPointing {
  /** 方位角、高度角、画面长边视场，弧度 */
  azimuth: number;
  altitude: number;
  fov: number;
}

export interface Place {
  name: string;
  /** WGS-84，弧度 */
  latitude: number;
  longitude: number;
}

export interface TerrainState {
  status: 'loading' | 'ready' | 'unavailable';
  /** 机位地面海拔；未载入时按海平面 */
  elevationM: number;
  skyline: Skyline | null;
  /** 按实测海拔抬高的山峰数；山峰数据不可用时为 null */
  raisedPeaks: number | null;
}

export type LayerId =
  'stars' | 'milkyWay' | 'survey' | 'ground' | 'labels' | 'horizontalGrid' | 'equatorialGrid';

/** 相机：模拟照片；肉眼：模拟现场所见 */
export type Viewing = 'camera' | 'eye';

export interface SceneState {
  place: Place;
  terrain: TerrainState;
  /** UTC 毫秒 */
  timeMs: number;
  /** 时间流速：0 暂停，1 实时，更大为加速 */
  rate: number;
  pointing: SkyPointing;
  /** 正在飞往的目标；拖动或缩放会打断 */
  destination: SkyPointing | null;
  viewing: Viewing;
  /** 自动曝光的补偿 */
  exposureEv: number;
  /** 手动曝光参数；null 为自动曝光 */
  manualExposure: CameraSettings | null;
  /** 白平衡色温；null 为自动 */
  whiteBalanceK: number | null;
  layers: Record<LayerId, boolean>;
  /** 巡天影像的载入进度；stalled 表示有瓦片因故障正等待重试 */
  survey: { pending: number; stalled: boolean };
}

const LOADING_TERRAIN: TerrainState = {
  status: 'loading',
  elevationM: 0,
  skyline: null,
  raisedPeaks: null,
};

export const useScene = create<SceneState>(() => ({
  place: { name: '四姑娘山 · 猫鼻梁', latitude: 30.9879 * RAD, longitude: 102.8512 * RAD },
  terrain: LOADING_TERRAIN,
  timeMs: Date.now(),
  rate: 0,
  pointing: { azimuth: 180 * RAD, altitude: 14 * RAD, fov: 100 * RAD },
  destination: null,
  viewing: 'camera',
  exposureEv: 0,
  manualExposure: null,
  whiteBalanceK: null,
  layers: {
    stars: true,
    milkyWay: true,
    survey: true,
    ground: true,
    labels: true,
    horizontalGrid: false,
    equatorialGrid: false,
  },
  survey: { pending: 0, stalled: false },
}));

/** 决定天空位置的部分：机位与时间 */
export type Moment = Pick<SceneState, 'place' | 'terrain' | 'timeMs'>;

export const siteOf = ({ place, terrain }: Pick<Moment, 'place' | 'terrain'>): Site => ({
  latitude: place.latitude,
  longitude: place.longitude,
  elevationM: terrain.elevationM,
});

export const setPlace = (place: Place) => useScene.setState({ place, terrain: LOADING_TERRAIN });

export const setTime = (timeMs: number) => useScene.setState({ timeMs });

export const flyTo = (destination: SkyPointing) => useScene.setState({ destination });

/** J2000 方向在当前时间、机位下的视方位与视高度。 */
export function apparentPosition(state: Moment, direction: Vec3) {
  const site = siteOf(state);
  const horizontal = rotate(celestialToHorizontal(state.timeMs, site), direction);
  return toHorizontal(applyRefraction(horizontal, airDensityRatio(site.elevationM)));
}

export function flyToCelestial(direction: Vec3, fov: number) {
  const [azimuth, altitude] = apparentPosition(useScene.getState(), direction);
  flyTo({ azimuth, altitude, fov });
}

export const toggleLayer = (id: LayerId) =>
  useScene.setState(({ layers }) => ({ layers: { ...layers, [id]: !layers[id] } }));
