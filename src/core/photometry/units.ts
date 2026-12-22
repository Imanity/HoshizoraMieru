import { RAD } from '../math/vec3.ts';

const ARCSEC2_IN_SR = (RAD / 3600) ** 2;

/** V 波段面亮度（mag/arcsec²）→ 亮度（cd/m²）。 */
export const surfaceBrightnessToLuminance = (mu: number) => 1.08e5 * 10 ** (-0.4 * mu);

/** 星等 → 照度（lx）。由上式乘以 1 arcsec² 的立体角得到，保证点源与面源自洽。 */
export const magnitudeToIlluminance = (m: number) =>
  surfaceBrightnessToLuminance(m) * ARCSEC2_IN_SR;
