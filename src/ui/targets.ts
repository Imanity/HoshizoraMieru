import type { Kind } from 'keshiki-engine/core/astro/catalog';
import {
  BODIES,
  fixedObject,
  GALACTIC_CENTER,
  type SkyObject,
  sightingOf,
} from 'keshiki-engine/core/astro/sky-object';
import { obstacleAt, type Townscape } from 'keshiki-engine/core/buildings/obstacles';
import { fromLonLat, RAD } from 'keshiki-engine/core/math/vec3';
import { RADIANTS } from 'keshiki-engine/core/meteors/showers';
import { apparentPosition, type Moment, siteOf } from 'keshiki-engine/state/scene';

/** 不依赖目录即可搜索的天体 */
export const BUILT_IN: SkyObject[] = [...Object.values(BODIES), GALACTIC_CENTER, ...RADIANTS];

const deepSky = (
  name: string,
  kind: Kind,
  [ra, dec]: [number, number],
  fovDeg: number,
  magnitude: number,
  sizeArcmin: number,
) =>
  fixedObject({
    names: [name],
    kind,
    direction: fromLonLat(ra * RAD, dec * RAD),
    magnitude,
    size: (sizeArcmin / 60) * RAD,
    fov: fovDeg * RAD,
  });

/** 常用目标，显示在时间栏上方；赤经赤纬为 J2000，度 */
export const FAVORITES: SkyObject[] = [
  BODIES.Sun,
  BODIES.Moon,
  BODIES.Venus,
  BODIES.Mars,
  BODIES.Jupiter,
  BODIES.Saturn,
  GALACTIC_CENTER,
  deepSky('猎户座大星云', '星云', [83.82, -5.39], 1.6, 4, 90),
  deepSky('仙女座星系', '星系', [10.68, 41.27], 4, 3.4, 178),
  deepSky('昴星团', '疏散星团', [56.75, 24.12], 3, 1.2, 150),
  deepSky('涡状星系', '星系', [202.47, 47.2], 0.5, 8.4, 14),
];

/** 天体此刻的视高度角 */
export const altitudeOf = (state: Moment, object: SkyObject) =>
  apparentPosition(state, sightingOf(object, state.timeMs, siteOf(state)).direction)[1];

/** 天体此刻的视位置，以及是否被地平线、山体、树或建筑遮挡；没有可信的位置时为 null */
export function visibilityOf(state: Moment, townscape: Townscape | null, { sight }: SkyObject) {
  const sighting = sight(state.timeMs, siteOf(state));
  if (!sighting) return null;
  const { direction } = sighting;
  const [azimuth, altitude] = apparentPosition(state, direction);
  return {
    ...sighting,
    azimuth,
    altitude,
    hidden: altitude < obstacleAt(state.terrain.skyline, townscape, azimuth).altitude,
  };
}
