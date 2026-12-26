import type { SkyObject } from 'keshiki-engine/core/astro/sky-object';
import { RAD } from 'keshiki-engine/core/math/vec3';
import type { Aim, CameraSetup } from 'keshiki-engine/core/optics/camera';
import type { Outlook } from 'keshiki-engine/core/terrain/skyline';
import {
  apparentPosition,
  initialScene,
  type LayerId,
  type MeteorAlignment,
  moveTo,
  type Place,
  type SceneState,
  type SkyPointing,
  siteOf,
} from 'keshiki-engine/state/scene';
import { create } from 'zustand';
import type { ArchOptions } from '../core/planner/arch.ts';
import type { Scheme } from '../core/planner/meteor-plan.ts';
import type { Segment } from '../core/planner/segments.ts';

/** 流星堆栈涵盖的时间：整晚，或此刻之前的一小时 */
export type MeteorSpan = 'night' | 'hour';

/** 保存机位时可以缺少的内容 */
export type SavedScenery =
  'imagery' | 'buildings' | 'roads' | 'forest' | 'season' | 'snow' | 'water';

/** 已存到本机的机位 */
export interface SavedPlace extends Place {
  savedAtMs: number;
  /** 眼睛离地的高度；早先保存的没有记录 */
  eyeHeightM?: number;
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

/** 场景，加上拍摄计划、流星堆栈的选项与离线 */
export interface AppState extends SceneState {
  /** 时间流速：0 暂停，1 实时，更大为加速 */
  rate: number;
  meteorSpan: MeteorSpan;
  meteorAlignment: MeteorAlignment;
  /** 随机模拟的种子；换一个数就是另一组流星 */
  meteorSeed: number;
  plan: ShootingPlan;
  /** 常用的相机与镜头组合 */
  savedCameras: CameraSetup[];
  offline: OfflineState;
}

/** 四姑娘山的四座山峰在画面中央 */
const FIRST_AIM = { azimuth: 30 * RAD, altitude: 14 * RAD };

export const useScene = create<AppState>(() => ({
  // 公路边的观景台。同名的地名标在东面的山脊上，四周是树林
  ...initialScene({
    name: '四姑娘山 · 猫鼻梁',
    latitude: 30.989 * RAD,
    longitude: 102.8424 * RAD,
  }),
  pointing: { ...FIRST_AIM, fov: 100 * RAD },
  rate: 0,
  meteorSpan: 'night',
  meteorAlignment: 'stars',
  meteorSeed: 1,
  plan: {
    mode: 'single',
    camera: {
      sensor: { widthMm: 36, heightMm: 24, megapixels: 24 },
      focalLengthMm: 24,
      portrait: false,
    },
    aim: { ...FIRST_AIM, roll: 0 },
    arch: { overlap: 0.3, skyMargin: 12 * RAD, groundMargin: 10 * RAD, grid: null },
    tile: 0,
    scheme: 'fixed',
    fisheyeMm: 8,
    edited: null,
  },
  savedCameras: [],
  offline: { available: false, places: [], progress: null, failed: false },
}));

export const setPlace = (place: Place) => moveTo(useScene, place);

export const changeOutlook = (change: Partial<Outlook>) =>
  useScene.setState(({ outlook }) => ({ outlook: { ...outlook, ...change } }));

export const setTime = (timeMs: number) => useScene.setState({ timeMs });

/** 停在某一时刻 */
export const jumpTo = (timeMs: number) => useScene.setState({ timeMs, rate: 0 });

export const flyTo = (destination: SkyPointing) => useScene.setState({ destination });

export function flyToObject({ sight, fov }: SkyObject) {
  const state = useScene.getState();
  const sighting = sight(state.timeMs, siteOf(state));
  if (!sighting) return; // 空间站的根数只在前后三天内可用
  const [azimuth, altitude] = apparentPosition(state, sighting.direction);
  flyTo({ azimuth, altitude, fov });
}

export const toggleLayer = (id: LayerId) =>
  useScene.setState(({ layers }) => ({ layers: { ...layers, [id]: !layers[id] } }));
