import { fromLonLat, RAD } from '../core/math/vec3.ts';

const target = (name: string, ra: number, dec: number, fov: number) => ({
  name,
  direction: fromLonLat(ra * RAD, dec * RAD),
  fov: fov * RAD,
});

/** 常用深空目标，赤经赤纬为 J2000，度。 */
export const DEEP_SKY_TARGETS = [
  target('银心', 266.42, -29.01, 60),
  target('猎户座大星云', 83.82, -5.39, 1.6),
  target('仙女座星系', 10.68, 41.27, 4),
  target('昴星团', 56.75, 24.12, 3),
  target('涡状星系', 202.47, 47.2, 0.5),
];
