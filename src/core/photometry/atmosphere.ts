import type { Vec3 } from '../math/vec3.ts';

/**
 * 线性 RGB 三个通道的等效波长。以 15 个波长的散射计算为基准选定，
 * 配合 scattering.ts 的校正矩阵，天空颜色误差约 4%，见 docs/rendering.md。
 */
const WAVELENGTHS_UM: Vec3 = [0.61, 0.54, 0.45];
const HUMIDITY_FACTOR = (1 - 0.32 / Math.log(0.4)) ** 1.33;

/**
 * 海平面以上整层大气的消光，天顶方向的星等数。
 * 瑞利散射与气溶胶的公式取自 Schaefer 1998（Sky & Telescope 95-5，VISLIMIT 程序），
 * 气溶胶按相对湿度 40% 计算，忽略季节变化与水汽吸收。
 * 臭氧按 300 多布森单位，吸收截面取自 Bruneton 2017 引用的 Serdyuchenko 等 2014。
 */
export const SEA_LEVEL_EXTINCTION = {
  rayleigh: WAVELENGTHS_UM.map((w) => 0.1066 * (w / 0.55) ** -4) as Vec3,
  aerosol: WAVELENGTHS_UM.map((w) => 0.1 * HUMIDITY_FACTOR * (w / 0.55) ** -1.3) as Vec3,
  ozone: [4.305e-25, 3.091e-25, 2.316e-26].map((m2) => 300 * 2.687e20 * m2 * 1.0857) as Vec3,
};
export const RAYLEIGH_SCALE_HEIGHT_M = 8200;
export const AEROSOL_SCALE_HEIGHT_M = 1500;
/** 1 光学厚度对应的星等 */
export const MAGNITUDES_PER_DEPTH = 1.0857;

export interface Atmosphere {
  /** 机位以上整层大气的消光，天顶方向的星等数；臭氧只吸收不散射 */
  rayleigh: Vec3;
  aerosol: Vec3;
  /** 以上两者与臭氧之和 */
  extinction: Vec3;
  /** 近地面水平方向的衰减系数，1/m，决定远山的通透程度 */
  haze: Vec3;
}

export function atmosphereAt(elevationM: number): Atmosphere {
  const above = (total: Vec3, scaleHeightM: number) =>
    total.map((k) => k * Math.exp(-elevationM / scaleHeightM)) as Vec3;
  const rayleigh = above(SEA_LEVEL_EXTINCTION.rayleigh, RAYLEIGH_SCALE_HEIGHT_M);
  const aerosol = above(SEA_LEVEL_EXTINCTION.aerosol, AEROSOL_SCALE_HEIGHT_M);
  return {
    rayleigh,
    aerosol,
    extinction: SEA_LEVEL_EXTINCTION.ozone.map((k, i) => k + rayleigh[i] + aerosol[i]) as Vec3,
    haze: rayleigh.map(
      (r, i) =>
        (r / RAYLEIGH_SCALE_HEIGHT_M + aerosol[i] / AEROSOL_SCALE_HEIGHT_M) / MAGNITUDES_PER_DEPTH,
    ) as Vec3,
  };
}

/** 大气质量，Rozenberg 1966；地平线处为 40，以下保持不变。 */
export function airmass(sinAltitude: number) {
  const c = Math.max(0, sinAltitude);
  return 1 / (c + 0.025 * Math.exp(-11 * c));
}

/** 天体光线穿过大气后剩余的比例。 */
export const transmittance = (sinAltitude: number, extinction: Vec3) =>
  extinction.map((k) => 10 ** (-0.4 * k * airmass(sinAltitude))) as Vec3;
