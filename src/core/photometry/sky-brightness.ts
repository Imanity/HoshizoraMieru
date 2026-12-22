import { dot, type Vec3 } from '../math/vec3.ts';
import { type Atmosphere, MAGNITUDES_PER_DEPTH } from './atmosphere.ts';
import { scatteredLight } from './scattering.ts';
import { magnitudeToIlluminance, surfaceBrightnessToLuminance } from './units.ts';

/** 无月、无光污染时的典型天顶亮度，含气辉、黄道光与暗星，Noll 等 2012 表 5（太阳活动低年） */
export const NATURAL_SKY = surfaceBrightnessToLuminance(22);

/**
 * 大气自身在天顶的发光：由上式扣除黄道光（60 S10）与暗星（约 20 S10）得到。
 * 颜色由 Noll 等 2012 表 2、表 3 的谱线与连续谱强度换算：绿线之外，红线与连续谱更强。
 */
const AIRGLOW_LUMINANCE = 1.04e-4;
const AIRGLOW_COLOR: Vec3 = [1.36, 0.955, 0.39];
export const AIRGLOW = AIRGLOW_COLOR.map((c) => c * AIRGLOW_LUMINANCE) as Vec3;

/** 天顶附近银河与黄道光的平均亮度：自然夜空减去气辉 */
export const STARLIGHT = NATURAL_SKY - AIRGLOW_LUMINANCE;

export interface LightSource {
  /** 地平坐标系中的视方向 */
  direction: Vec3;
  magnitude: number;
}

export interface SkyConditions extends Pick<Atmosphere, 'rayleigh' | 'aerosol'> {
  elevationM: number;
  sun: LightSource;
  moon: LightSource;
}

/** 日光或月光经大气散射后的亮度。 */
function scattered(direction: Vec3, source: LightSource, elevationM: number) {
  // 视线低于地平线时按对称处理，隐藏地景后仍可查看未升起的天体
  const mirrored: Vec3 = [direction[0], direction[1], Math.abs(direction[2])];
  const illuminance = magnitudeToIlluminance(source.magnitude);
  return scatteredLight({
    altitude: elevationM / 1000,
    sinView: mirrored[2],
    sinSource: source.direction[2],
    cosAngle: dot(mirrored, source.direction),
  }).map((value) => value * illuminance);
}

/**
 * 气辉：低空视线穿过更厚的发光层（van Rhijn 效应，层高 90 km），但也受到更多消光；
 * 消光又被其他方向散射来的气辉部分补回。Noll 等 2012 式 23–25。
 */
function airglow(sinAltitude: number, { rayleigh, aerosol }: SkyConditions) {
  const thickness = 1 / Math.sqrt(1 - 0.972 * (1 - sinAltitude * sinAltitude));
  const byRayleigh = 1.669 * Math.log10(thickness) - 0.146;
  const byAerosol = 1.732 * Math.log10(thickness) - 0.318;
  return AIRGLOW.map((luminance, i) => {
    const depth = (byRayleigh * rayleigh[i] + byAerosol * aerosol[i]) / MAGNITUDES_PER_DEPTH;
    return luminance * thickness * Math.exp(-depth * thickness);
  });
}

/**
 * 晴空某方向上大气自身的亮度，cd/m²，线性 RGB：日光与月光的散射，加气辉。
 * 与 shaders/sky-brightness.glsl 一致，由 atmosphere.gl.test.ts 校验。
 */
export function skyLuminance(direction: Vec3, conditions: SkyConditions): Vec3 {
  const bySun = scattered(direction, conditions.sun, conditions.elevationM);
  const byMoon = scattered(direction, conditions.moon, conditions.elevationM);
  return airglow(direction[2], conditions).map((v, i) => v + bySun[i] + byMoon[i]) as Vec3;
}
