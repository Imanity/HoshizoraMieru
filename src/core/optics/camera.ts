import { fromHorizontal } from '../astro/horizontal.ts';
import type { Vec3 } from '../math/vec3.ts';
import { frameView, ndcToDirection, project, toViewSpace, type ViewFrame } from './projection.ts';

export interface Sensor {
  /** 横放时的宽与高 */
  widthMm: number;
  heightMm: number;
  megapixels: number;
}

export interface CameraSetup {
  sensor: Sensor;
  focalLengthMm: number;
  /** 竖拍 */
  portrait: boolean;
}

/** 三脚架上相机的朝向，地平坐标系，弧度 */
export interface Aim {
  azimuth: number;
  altitude: number;
  /** 绕光轴的倾角，从相机后方看顺时针为正 */
  roll: number;
}

/** 全画幅的对角线，用来换算等效焦距 */
const FULL_FRAME_DIAGONAL_MM = Math.hypot(36, 24);
/** 恒星因地球自转移动的速度，角秒每秒；天赤道处最快 */
const SIDEREAL_RATE = 15.041;
const ARCSEC_PER_RADIAN = 206_265;

/** 画面的宽与高，mm */
export const imageSize = ({ sensor: { widthMm, heightMm }, portrait }: CameraSetup) =>
  portrait ? ([heightMm, widthMm] as const) : ([widthMm, heightMm] as const);

/** 水平与竖直视场，弧度：2·atan(d / 2f) */
export const fieldOfView = (camera: CameraSetup) =>
  imageSize(camera).map((size) => 2 * Math.atan(size / 2 / camera.focalLengthMm)) as [
    horizontal: number,
    vertical: number,
  ];

/** 相机拍到的画面，直线投影。归一化坐标 ±1 即画面边缘。 */
export function cameraView(camera: CameraSetup, { azimuth, altitude, roll }: Aim): ViewFrame {
  const forward = fromHorizontal(azimuth, altitude);
  const fov = Math.max(...fieldOfView(camera));
  return frameView({ forward, fov, k: 0, roll }, ...imageSize(camera));
}

const CORNERS = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
] as const;

/** 画框在天球上的闭合轮廓，每条边取若干点，首尾不重复 */
export const outline = (view: ViewFrame, pointsPerEdge = 16): Vec3[] =>
  CORNERS.flatMap(([x, y], corner) => {
    const [nextX, nextY] = CORNERS[(corner + 1) % 4];
    return Array.from({ length: pointsPerEdge }, (_, i) => {
      const t = i / pointsPerEdge;
      return ndcToDirection(x + (nextX - x) * t, y + (nextY - y) * t, view);
    });
  });

/** 方向是否落在画面内 */
export function contains(view: ViewFrame, direction: Vec3) {
  const point = project(toViewSpace(direction, view), view.k);
  return (
    point !== null &&
    Math.abs(point[0]) <= view.halfExtent[0] &&
    Math.abs(point[1]) <= view.halfExtent[1]
  );
}

export const pixelPitchUm = ({ widthMm, heightMm, megapixels }: Sensor) =>
  Math.sqrt((widthMm * heightMm) / megapixels);

/**
 * 星点不拖线的最长快门，秒。NPF 公式的简化式 (35N + 30p) / f，由 Frédéric Michaud 为
 * 勒阿弗尔天文学会提出，见 https://petapixel.com/2017/04/07/npf-rule-formula-sharp-star-photos-every-time/。
 * 按天赤道计算；完整式还要除以 cos(赤纬)，因此天极附近可以更长。
 */
export const npfShutterS = ({ sensor, focalLengthMm }: CameraSetup, aperture: number) =>
  (35 * aperture + 30 * pixelPitchUm(sensor)) / focalLengthMm;

/** 500 法则：500 除以等效焦距，秒。不考虑像素大小，用高像素相机时偏长。 */
export const rule500ShutterS = ({ sensor, focalLengthMm }: CameraSetup) =>
  (500 * Math.hypot(sensor.widthMm, sensor.heightMm)) / FULL_FRAME_DIAGONAL_MM / focalLengthMm;

/** 曝光期间天赤道处的恒星在画面中央移动的像素数 */
export const trailPixels = ({ sensor, focalLengthMm }: CameraSetup, shutterS: number) =>
  ((SIDEREAL_RATE * shutterS) / ARCSEC_PER_RADIAN) *
  ((focalLengthMm * 1000) / pixelPitchUm(sensor));
