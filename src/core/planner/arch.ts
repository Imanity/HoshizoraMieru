import { fromGalactic } from 'keshiki-engine/core/astro/galactic';
import { toHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { type Mat3, rotate } from 'keshiki-engine/core/math/mat3';
import { combine, RAD } from 'keshiki-engine/core/math/vec3';
import { type Aim, type CameraSetup, fieldOfView } from 'keshiki-engine/core/optics/camera';
import { type Skyline, skylineAltitude } from 'keshiki-engine/core/terrain/skyline';

export interface ArchOptions {
  /** 相邻画幅重叠的比例，0–1 */
  overlap: number;
  /** 银道面两侧与拱顶上方留出的宽度，弧度 */
  skyMargin: number;
  /** 最低的地平线以下留出的地景，弧度 */
  groundMargin: number;
  /** 列数与行数；null 为自动 */
  grid: { cols: number; rows: number } | null;
}

/** 银道面在地平线以上的半圆，由最高点即可完全确定：两端落在其左右各 90° 的地平线上。 */
export interface Arch {
  azimuth: number;
  altitude: number;
}

export interface Panorama {
  arch: Arch;
  /** 自下而上；同一行的方位由左到右 */
  rows: { altitude: number; azimuths: number[]; stepAzimuth: number }[];
  /** 按拍摄顺序排列的每一张 */
  tiles: Aim[];
  /** 自动求出的列数（最下面一行）与行数 */
  needed: { cols: number; rows: number };
  /** 盖住了整条拱桥 */
  complete: boolean;
}

const GALACTIC_POLE = fromGalactic(0, Math.PI / 2);
/** 拱顶更高时，各行所需的列数相差很大，不再使用整齐的行列 */
const STEEP = 70 * RAD;
/** 云台刻度：步距较大时取整度，长焦取 0.1° */
const DEGREE = RAD;
const FINE = 0.1 * RAD;
const COARSE_STEP = 10 * RAD;
/** 浮点误差不应多出一列 */
const EPSILON = 1e-9;

/** 拱顶与银极同在一个竖直圈上、相距 90°。 */
export function galacticArch(celestial: Mat3): Arch {
  const pole = rotate(celestial, GALACTIC_POLE);
  const [azimuth, altitude] = toHorizontal(combine([pole[2] < 0 ? -1 : 1, pole]));
  return { azimuth: (azimuth + Math.PI) % (2 * Math.PI), altitude: Math.PI / 2 - altitude };
}

/** 拱桥两端之间最低的天际线，弧度 */
export function lowestHorizon({ azimuth }: Arch, skyline: Skyline | null) {
  if (!skyline) return 0;
  const altitudes = Array.from({ length: 181 }, (_, i) =>
    skylineAltitude(skyline, azimuth + (i + 270) * RAD),
  );
  return Math.min(...altitudes);
}

/**
 * 仰角为 center 的画幅，其侧边在某高度处与中心的方位差。
 * 侧边所在平面的法线为 r − t·f（r 为右方，f 为光轴，t 为半宽的正切），与该高度的方向点乘为零即得：
 * sin A − t·cos(center)·cos A = t·sin(center)·tan(altitude)。无解时画幅包含天顶，各方位都拍得到。
 */
function halfWidthAt(altitude: number, center: number, halfFov: number) {
  const t = Math.tan(halfFov);
  const base = Math.atan(t * Math.cos(center));
  const lift = Math.cos(base) * t * Math.sin(center) * Math.tan(altitude);
  return lift >= 1 ? Math.PI : base + Math.asin(Math.max(-1, lift));
}

const grainOf = (step: number) => (step >= COARSE_STEP ? DEGREE : FINE);

/** 用不超过 maxStep 的步距盖住 span，返回张数与步距；步距取云台刻度的整数倍。 */
function divide(span: number, size: number, maxStep: number, count: number | null) {
  const grain = grainOf(maxStep);
  const largest = Math.max(grain, Math.floor(maxStep / grain + EPSILON) * grain);
  const rest = Math.max(0, span - size);
  const needed = 1 + Math.ceil(rest / largest - EPSILON);
  const used = count ?? needed;
  const even = used > 1 ? Math.ceil(rest / (used - 1) / grain - EPSILON) * grain : 0;
  return { needed, count: used, step: Math.min(largest, even) };
}

/** 以 center 为中心等距排列，首项取云台刻度的整数倍 */
function spread(center: number, step: number, count: number) {
  const grain = grainOf(step || COARSE_STEP);
  const first = Math.round((center - (step * (count - 1)) / 2) / grain) * grain;
  return Array.from({ length: count }, (_, i) => first + i * step);
}

/** 画幅的上下边是大圆弧，偏离中心 offset 的方位处更靠近地平线；返回为此应对准的高度。 */
const reach = (altitude: number, offset: number) =>
  Math.abs(altitude) < Math.PI / 2
    ? Math.atan(Math.tan(altitude) / Math.max(EPSILON, Math.cos(offset)))
    : altitude;

/** 在某高度处，以银道面为中心、两侧各宽 margin 的银河带离拱顶方位最远多少；整圈都有时为 π。 */
function bandHalfSpan({ altitude: apex }: Arch, altitude: number, margin: number) {
  const cosine =
    (Math.cos(apex) * Math.sin(altitude) - Math.sin(margin)) /
    (Math.sin(apex) * Math.cos(altitude));
  return Math.acos(Math.min(1, Math.max(-1, cosine)));
}

/** 求能盖住整条拱桥的行列，以及每一张的指向。horizon 为拱桥范围内最低的天际线。 */
export function planArch(
  arch: Arch,
  horizon: number,
  camera: CameraSetup,
  { overlap, skyMargin, groundMargin, grid }: ArchOptions,
): Panorama {
  const [fovAcross, fovUp] = fieldOfView(camera);
  const uniform = grid !== null || arch.altitude <= STEEP;
  const halfSpan = Math.PI / 2 + skyMargin;

  const cover = (bottom: number, top: number) => {
    const vertical = divide(top - bottom, fovUp, fovUp * (1 - overlap), grid?.rows ?? null);
    const altitudes = spread((top + bottom) / 2, vertical.step, vertical.count);
    const strips = altitudes.map((altitude) => {
      // 画幅越靠近地平线，占的方位越窄，因此按该行最低的天空处计算，其上方只会重叠更多
      const lowest = Math.min(altitude, Math.max(horizon, altitude - fovUp / 2));
      const highest = Math.min(Math.PI / 2 - EPSILON, altitude + fovUp / 2);
      return {
        width: 2 * halfWidthAt(lowest, altitude, fovAcross / 2),
        span: uniform
          ? 2 * halfSpan
          : 2 * Math.max(...[lowest, highest].map((h) => bandHalfSpan(arch, h, skyMargin))),
      };
    });
    const columns = strips.map((strip) => {
      // 整齐的行列以最下面一行为准，越往上重叠越多
      const { width, span } = uniform ? strips[0] : strip;
      return divide(span, width, width * (1 - overlap), grid?.cols ?? null);
    });
    const rows = altitudes.map((altitude, i) => ({
      altitude,
      stepAzimuth: columns[i].step,
      azimuths: spread(arch.azimuth, columns[i].step, columns[i].count),
    }));
    return { rows, needed: { cols: columns[0].needed, rows: vertical.needed } };
  };

  const bottom = horizon - groundMargin;
  // 银河带盖过天顶时，画面也须越过天顶，对面方位的几张才能在此相接
  const top = Math.min(Math.PI / 2 + (overlap * fovUp) / 2, arch.altitude + skyMargin);
  // 列距确定之后，再补上两列之间上下边向地平线靠拢的部分
  const draft = cover(bottom, top).rows;
  const { rows, needed } = cover(
    Math.min(bottom, reach(bottom, draft[0].stepAzimuth / 2)),
    Math.max(top, reach(top, draft[draft.length - 1].stepAzimuth / 2)),
  );
  return {
    arch,
    rows,
    // 先拍靠近地平线的一行，再逐行向上；隔行反向，云台少走回头路
    tiles: rows.flatMap(({ altitude, azimuths }, row) =>
      (row % 2 ? azimuths.toReversed() : azimuths).map((azimuth) => ({
        azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI),
        altitude,
        roll: 0,
      })),
    ),
    needed,
    complete: !grid || (grid.cols >= needed.cols && grid.rows >= needed.rows),
  };
}

/** 每张之间转动云台并等待稳定的时间，秒；经验值 */
const MOVE_S = 5;
/** 天空每秒转过的角度，弧度 */
const SKY_ROTATION = (2 * Math.PI) / 86_164;

/** 整组所需的时间，以及其间天空转过的角度 */
export function captureCost(count: number, shutterS: number) {
  const seconds = count * shutterS + (count - 1) * MOVE_S;
  return { seconds, rotation: seconds * SKY_ROTATION };
}
