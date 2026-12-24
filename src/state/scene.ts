import { create } from 'zustand';
import type { CatalogObject } from '../core/astro/catalog.ts';
import type { Comet } from '../core/astro/comet.ts';
import { celestialToHorizontal } from '../core/astro/ephemeris.ts';
import { type Site, toHorizontal } from '../core/astro/horizontal.ts';
import { airDensityRatio, applyRefraction } from '../core/astro/refraction.ts';
import type { SkyObject } from '../core/astro/sky-object.ts';
import type { Box } from '../core/layout/labels.ts';
import { rotate } from '../core/math/mat3.ts';
import { RAD, type Vec3 } from '../core/math/vec3.ts';
import type { Aim, CameraSetup } from '../core/optics/camera.ts';
import type { CameraSettings } from '../core/photometry/exposure.ts';
import type { CameraBody } from '../core/photometry/h-alpha.ts';
import type { Atlas } from '../core/photometry/pollution-atlas.ts';
import type { ArchOptions } from '../core/planner/arch.ts';
import type { Scheme } from '../core/planner/meteor-plan.ts';
import type { Segment } from '../core/planner/segments.ts';
import type { Terrain } from '../core/terrain/elevation-map.ts';
import { distanceBetween } from '../core/terrain/geodesy.ts';
import type { Skyline } from '../core/terrain/skyline.ts';
import type { Tide } from '../core/water/tide.ts';
import type { PastCover } from '../core/weather/climate.ts';
import type { Forecast } from '../core/weather/forecast.ts';
import type { Buildings } from '../data/buildings.ts';
import type { Snow } from '../data/snow.ts';
import type { Water } from '../data/water.ts';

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
  status: LoadStatus;
  /** 机位地面海拔；未载入时按海平面。在附近移动时，新地形就绪前以下各项仍是原来的 */
  elevationM: number;
  skyline: Skyline | null;
  /** 供绘制的地形与所需的影像；没有高程数据时为 null */
  ground: Pick<Terrain, 'levels' | 'imagery'> | null;
  /** 按实测海拔抬高的山峰数；山峰数据不可用时为 null */
  raisedPeaks: number | null;
}

/** 天空与地面 */
export type SceneryId = 'stars' | 'milkyWay' | 'survey' | 'comets' | 'ground';
/** 现场条件 */
export type ConditionId =
  'lightPollution' | 'buildings' | 'models' | 'snow' | 'water' | 'weather' | 'meteors';
/** 各类标注；labels 为总开关 */
export type AnnotationId =
  | 'compass'
  | 'constellations'
  | 'starNames'
  | 'solarSystem'
  | 'deepSky'
  | 'radiants'
  | 'galacticPlane';
export type GridId = 'horizontalGrid' | 'equatorialGrid' | 'eclipticGrid';
export type LayerId = SceneryId | ConditionId | 'labels' | AnnotationId | GridId;

/** 流星堆栈涵盖的时间：整晚，或此刻之前的一小时 */
export type MeteorSpan = 'night' | 'hour';

/** 流星堆栈如何对齐：按星空，从辐射点散开；或按地景，留在各自实际出现的位置 */
export type MeteorAlignment = 'stars' | 'ground';

/** 相机：模拟照片；肉眼：模拟现场所见 */
export type Viewing = 'camera' | 'eye';

/** 保存机位时可以缺少的内容 */
export type SavedScenery = 'imagery' | 'buildings' | 'snow' | 'water';

/** 已存到本机的机位 */
export interface SavedPlace extends Place {
  savedAtMs: number;
  /** 当时未能载入的内容；早先保存的没有记录 */
  missing?: SavedScenery[];
}

export interface OfflineState {
  /** 浏览器支持离线使用 */
  available: boolean;
  places: SavedPlace[];
  /** 正在保存时的进度，0–1 */
  progress: number | null;
  /** 上一次保存没有成功 */
  failed: boolean;
}

export type LoadStatus = 'loading' | 'ready' | 'unavailable';

/** 知道完成了多少的下载；surroundings 为预载四周的内容 */
export type DownloadId =
  'terrain' | 'imagery' | 'buildings' | 'models' | 'snow' | 'water' | 'surroundings';

/** 异步载入的内容；未就绪时 items 为空 */
export interface Loadable<T> {
  status: LoadStatus;
  items: T;
}

/** 用户改动过的流星雨计划，只对当时的夜晚、机位与方案有效 */
export interface EditedPlan {
  nightMs: number;
  place: Place;
  scheme: Scheme;
  segments: Segment[];
}

/** 拍摄计划：单张取景、拼接整条银河拱桥，或整晚拍摄流星雨 */
export interface ShootingPlan {
  mode: 'single' | 'arch' | 'meteors';
  camera: CameraSetup;
  /** 单张的指向 */
  aim: Aim;
  arch: ArchOptions;
  /** 拱桥中正在查看的一张，按拍摄顺序 */
  tile: number;
  /** 流星雨的拍摄方案 */
  scheme: Scheme;
  /** 鱼眼方案所用镜头的焦距；画幅与 camera 相同 */
  fisheyeMm: number;
  /** null 为自动生成 */
  edited: EditedPlan | null;
}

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
  /** 决定 Hα 星云的亮度 */
  cameraBody: CameraBody;
  /** 自动曝光的补偿 */
  exposureEv: number;
  /** 相机的曝光参数；快门建议以此为准，画面亮度仅在手动曝光时采用 */
  cameraSettings: CameraSettings;
  manualExposure: boolean;
  /** 白平衡色温；null 为自动 */
  whiteBalanceK: number | null;
  layers: Record<LayerId, boolean>;
  /** 恒星与深空天体 */
  catalog: Loadable<CatalogObject[]>;
  comets: Loadable<Comet[]>;
  /** 机位四周的光污染 */
  atlas: Loadable<Atlas | null>;
  /** 手动指定的天顶亮度（SQM 读数）；null 为按图集估计 */
  skyQuality: number | null;
  /** 四周的建筑；在附近移动时，新的就绪前仍是原来的 */
  buildings: Loadable<Buildings | null>;
  /** 地面的积雪；这段时间没有可用的影像时 items 为 null */
  snow: Loadable<Snow | null>;
  /** 海洋、湖泊与河流的范围 */
  water: Loadable<Water | null>;
  /** 最近的海面的潮汐；离海很远时 items 为 null */
  tide: Loadable<Tide | null>;
  /** 手动指定的风速，m/s，决定水面的波浪；null 为按预报 */
  windMps: number | null;
  forecast: Loadable<Forecast | null>;
  /** 往年同期的云量，时间超出预报范围时使用 */
  climate: Loadable<PastCover | null>;
  meteorSpan: MeteorSpan;
  meteorAlignment: MeteorAlignment;
  /** 随机模拟的种子；换一个数就是另一组流星 */
  meteorSeed: number;
  /** 界面占用的区域，CSS 像素；标注会避开 */
  panels: Box[];
  plan: ShootingPlan;
  /** 常用的相机与镜头组合 */
  savedCameras: CameraSetup[];
  offline: OfflineState;
  /** 在天空中显示画框 */
  framing: boolean;
  /** 画面换成相机所见 */
  viewfinder: boolean;
  /** 正在查看的天体 */
  selection: SkyObject | null;
  /** 绘制夜空必需的数据；milkyWay 包括发射星云 */
  sources: Record<'stars' | 'milkyWay' | 'ground', LoadStatus>;
  /** 巡天影像的载入进度；stalled 表示有瓦片因故障正等待重试 */
  survey: { pending: number; stalled: boolean };
  /** 正在进行的下载，以及完成的比例 */
  downloads: Partial<Record<DownloadId, number>>;
}

const LOADING_TERRAIN: TerrainState = {
  status: 'loading',
  elevationM: 0,
  skyline: null,
  ground: null,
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
  cameraBody: 'stock',
  exposureEv: 0,
  cameraSettings: { iso: 6400, aperture: 2.8, shutterS: 20 },
  manualExposure: false,
  whiteBalanceK: null,
  layers: {
    stars: true,
    milkyWay: true,
    survey: true,
    comets: true,
    ground: true,
    lightPollution: true,
    buildings: true,
    models: true,
    snow: true,
    water: true,
    weather: false,
    meteors: false,
    labels: true,
    compass: true,
    constellations: true,
    starNames: true,
    solarSystem: true,
    deepSky: true,
    radiants: true,
    galacticPlane: false,
    horizontalGrid: false,
    equatorialGrid: false,
    eclipticGrid: false,
  },
  catalog: { status: 'loading', items: [] },
  comets: { status: 'loading', items: [] },
  atlas: { status: 'loading', items: null },
  skyQuality: null,
  buildings: { status: 'loading', items: null },
  snow: { status: 'loading', items: null },
  water: { status: 'loading', items: null },
  tide: { status: 'loading', items: null },
  windMps: null,
  forecast: { status: 'loading', items: null },
  climate: { status: 'loading', items: null },
  meteorSpan: 'night',
  meteorAlignment: 'stars',
  meteorSeed: 1,
  panels: [],
  plan: {
    mode: 'single',
    camera: {
      sensor: { widthMm: 36, heightMm: 24, megapixels: 24 },
      focalLengthMm: 24,
      portrait: false,
    },
    aim: { azimuth: 180 * RAD, altitude: 14 * RAD, roll: 0 },
    arch: { overlap: 0.3, skyMargin: 12 * RAD, groundMargin: 10 * RAD, grid: null },
    tile: 0,
    scheme: 'fixed',
    fisheyeMm: 8,
    edited: null,
  },
  savedCameras: [],
  offline: { available: false, places: [], progress: null, failed: false },
  framing: false,
  viewfinder: false,
  selection: null,
  sources: { stars: 'loading', milkyWay: 'loading', ground: 'loading' },
  survey: { pending: 0, stalled: false },
  downloads: {},
}));

/** 画面中的建筑；关闭时、以及还没有换成此处的建筑时为 null */
export const townscapeOf = ({ layers, buildings }: Pick<SceneState, 'layers' | 'buildings'>) =>
  layers.buildings && buildings.status === 'ready' ? buildings.items : null;

/** 决定天空位置的部分：机位与时间 */
export type Moment = Pick<SceneState, 'place' | 'terrain' | 'timeMs'>;

export const siteOf = ({ place, terrain }: Pick<Moment, 'place' | 'terrain'>): Site => ({
  latitude: place.latitude,
  longitude: place.longitude,
  elevationM: terrain.elevationM,
});

/** 移动不到这么远时，原来的地形、积雪与天气大致仍然适用，留到新的就绪为止 */
export const NEARBY_M = 10_000;
export const isNearby = (a: Place, b: Place) => distanceBetween(a, b) < NEARBY_M;

export const setPlace = (place: Place) =>
  useScene.setState((state) => ({
    place,
    terrain: isNearby(place, state.place)
      ? { ...state.terrain, status: 'loading' }
      : LOADING_TERRAIN,
  }));

/** 报告一项下载的进度；结束后以 null 移除。只留到百分之一：缓存中的瓦片会在一瞬间报告几十次 */
export const reportDownload = (id: DownloadId, fraction: number | null) =>
  useScene.setState((state) => {
    const { [id]: former, ...others } = state.downloads;
    const rounded = fraction === null ? undefined : Math.round(fraction * 100) / 100;
    if (rounded === former) return state;
    return { downloads: rounded === undefined ? others : { ...others, [id]: rounded } };
  });

export const setTime = (timeMs: number) => useScene.setState({ timeMs });

export const flyTo = (destination: SkyPointing) => useScene.setState({ destination });

/** J2000 方向在当前时间、机位下的视方位与视高度。 */
export function apparentPosition(state: Moment, direction: Vec3) {
  const site = siteOf(state);
  const horizontal = rotate(celestialToHorizontal(state.timeMs, site), direction);
  return toHorizontal(applyRefraction(horizontal, airDensityRatio(site.elevationM)));
}

export function flyToObject({ sight, fov }: SkyObject) {
  const state = useScene.getState();
  const { direction } = sight(state.timeMs, siteOf(state));
  const [azimuth, altitude] = apparentPosition(state, direction);
  flyTo({ azimuth, altitude, fov });
}

export const toggleLayer = (id: LayerId) =>
  useScene.setState(({ layers }) => ({ layers: { ...layers, [id]: !layers[id] } }));
