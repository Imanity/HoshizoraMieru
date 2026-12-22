import type { CelestialObject, Kind } from '../core/astro/catalog.ts';
import { type BodyId, bodyDirection } from '../core/astro/ephemeris.ts';
import { BODY_NAMES } from '../core/astro/names.ts';
import { fromLonLat, RAD, type Vec3 } from '../core/math/vec3.ts';
import { skylineAltitude } from '../core/terrain/skyline.ts';
import { apparentPosition, type Moment, siteOf } from '../state/scene.ts';

/** 可以飞往的目标 */
export interface Target {
  /** 最通行的名称在前 */
  names: string[];
  kind: Kind;
  magnitude: number | null;
  /** 合适的视场，弧度 */
  fov: number;
  directionAt(state: Moment): Vec3;
}

const BODIES: [id: BodyId, fovDeg: number][] = [
  ['Sun', 60],
  ['Moon', 2],
  ['Mercury', 0.1],
  ['Venus', 0.1],
  ['Mars', 0.1],
  ['Jupiter', 0.3],
  ['Saturn', 0.1],
  ['Uranus', 0.05],
  ['Neptune', 0.05],
];

export const SOLAR_SYSTEM = BODIES.map(
  ([id, fovDeg]): Target => ({
    names: [BODY_NAMES[id], id],
    kind: '太阳系',
    magnitude: null,
    fov: fovDeg * RAD,
    directionAt: (state) => bodyDirection(id, state.timeMs, siteOf(state)).direction,
  }),
);

const fixed = (
  names: string[],
  kind: Kind,
  [ra, dec]: [number, number],
  fovDeg: number,
): Target => {
  const direction = fromLonLat(ra * RAD, dec * RAD);
  return { names, kind, magnitude: null, fov: fovDeg * RAD, directionAt: () => direction };
};

export const GALACTIC_CENTER = fixed(['银心', 'Sgr A*'], '天区', [266.42, -29.01], 60);

/** 常用目标，显示在时间栏上方；赤经赤纬为 J2000，度 */
export const FAVORITES = [
  ...SOLAR_SYSTEM.filter(({ names }) => !['水星', '天王星', '海王星'].includes(names[0])),
  GALACTIC_CENTER,
  fixed(['猎户座大星云'], '星云', [83.82, -5.39], 1.6),
  fixed(['仙女座星系'], '星系', [10.68, 41.27], 4),
  fixed(['昴星团'], '疏散星团', [56.75, 24.12], 3),
  fixed(['涡状星系'], '星系', [202.47, 47.2], 0.5),
];

const STAR_FOV = 8 * RAD;
const [MIN_FOV, MAX_FOV] = [0.1 * RAD, 60 * RAD];
/** 大小未知的天体按此估计 */
const UNKNOWN_SIZE = (10 / 60) * RAD;

/** 目录中的天体。视场取长轴的 2.5 倍，天体约占画面宽度的四成。 */
export function toTarget({ names, kind, magnitude, direction, size }: CelestialObject): Target {
  const fitting = Math.min(MAX_FOV, Math.max(MIN_FOV, 2.5 * (size ?? UNKNOWN_SIZE)));
  return {
    names,
    kind,
    magnitude,
    fov: kind === '恒星' ? STAR_FOV : fitting,
    directionAt: () => direction,
  };
}

/** 目标此刻的视高度，以及是否被地平线或山体遮挡 */
export function visibilityOf(state: Moment, target: Target) {
  const [azimuth, altitude] = apparentPosition(state, target.directionAt(state));
  const { skyline } = state.terrain;
  return { altitude, hidden: altitude < (skyline ? skylineAltitude(skyline, azimuth) : 0) };
}
