import type { Object3D } from 'three';
import type { CatalogObject } from '../core/astro/catalog.ts';
import type { Comet, CometState } from '../core/astro/comet.ts';
import type { BodyId, BodyState } from '../core/astro/ephemeris.ts';
import type { Site } from '../core/astro/horizontal.ts';
import type { SkyObject } from '../core/astro/sky-object.ts';
import type { Box } from '../core/layout/labels.ts';
import { type Mat3, rotateInverse } from '../core/math/mat3.ts';
import { RAD, type Vec3 } from '../core/math/vec3.ts';
import { type ViewFrame, viewRadius } from '../core/optics/projection.ts';
import type { Atmosphere } from '../core/photometry/atmosphere.ts';
import type { CameraBody } from '../core/photometry/h-alpha.ts';
import type { SkyConditions } from '../core/photometry/sky-brightness.ts';
import type { Skyline } from '../core/terrain/skyline.ts';
import type { Weather } from '../core/weather/forecast.ts';
import type { LayerId, Viewing } from '../state/scene.ts';

export interface FrameBody extends BodyState {
  id: BodyId;
  /** 地平坐标系中的视方向，含大气折射 */
  apparent: Vec3;
}

export interface FrameComet extends CometState {
  comet: Comet;
  /** J2000 */
  direction: Vec3;
}

/** 照亮地面的三种光，线性 RGB，lx */
export interface Lighting {
  /** 天空漫射光在水平面上的照度 */
  skylight: Vec3;
  /** 垂直于光线方向的照度 */
  sunlight: Vec3;
  moonlight: Vec3;
}

/** 拍摄计划中的各张 */
export interface Shots {
  /** 按拍摄顺序 */
  views: ViewFrame[];
  selected: number;
  /** 可以在天空中拖动 */
  movable: boolean;
  viewfinder: boolean;
}

/** 每帧的只读快照，各图层只读它，不各自重复推导。 */
export interface FrameState {
  /** 视线，地平坐标系 */
  view: ViewFrame;
  /** 视角正在过渡，需要继续绘制 */
  moving: boolean;
  /** 飞行目的地的视线；不在飞行时为 null */
  destination: ViewFrame | null;
  /** 画布尺寸，物理像素 */
  width: number;
  height: number;
  pixelRatio: number;
  site: Site;
  /** J2000 → 地平坐标系 */
  celestial: Mat3;
  airDensity: number;
  atmosphere: Atmosphere;
  sky: SkyConditions;
  /** 不显示天气，或没有此刻的预报时为 null */
  weather: Weather | null;
  bodies: Record<BodyId, FrameBody>;
  /** 亮度足以在长焦下看到的彗星，由亮到暗 */
  comets: FrameComet[];
  catalog: CatalogObject[];
  selection: SkyObject | null;
  /** 不显示画框时为 null */
  shots: Shots | null;
  /** 界面占用的区域，CSS 像素 */
  panels: Box[];
  lighting: Lighting;
  skyline: Skyline;
  /** 日、月在天际线以上的程度，0–1；被山挡住时近处空气不再被直射光照亮 */
  clearance: [sun: number, moon: number];
  viewing: Viewing;
  cameraBody: CameraBody;
  /** 亮度（cd/m²）→ 色调映射输入 */
  exposure: number;
  /** 各通道的白平衡增益 */
  whiteBalance: Vec3;
  /** 是否播放星点闪烁：仅肉眼模式，且系统未要求减少动态效果 */
  animateStars: boolean;
  layers: Record<LayerId, boolean>;
  /** 场景时间，UTC 毫秒 */
  timeMs: number;
  /** 动画时间，毫秒 */
  now: number;
}

export interface SkyLayer {
  /** celestial 写入 HDR 缓冲；overlay 在色调映射之后绘制，不受曝光影响 */
  readonly pass: 'celestial' | 'overlay';
  readonly object: Object3D;
  /** 返回 true 表示动画未结束，需要继续绘制 */
  update(frame: FrameState): boolean;
  dispose(): void;
}

/** celestial 内由远及近的绘制顺序；巡天瓦片使用 0–9 */
export const RENDER_ORDER = {
  showpieces: 20,
  diffuseLight: 50,
  stars: 100,
  comets: 105,
  planets: 110,
  planetDiscs: 115,
  sun: 120,
  moon: 130,
  skyGlow: 200,
  clouds: 250,
  ground: 300,
};

/** 折射最多使天体偏移约 0.6°，查找画面内的天体时留出余量 */
const REFRACTION_MARGIN = 0.6 * RAD;

/** 画面覆盖的天区，J2000；半径不超过半个天球 */
export const visibleSky = (view: ViewFrame, celestial: Mat3) => ({
  center: rotateInverse(celestial, view.forward),
  radius: Math.min(viewRadius(view) + REFRACTION_MARGIN, Math.PI / 2 - 1e-3),
});
