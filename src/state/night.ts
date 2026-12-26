import { memoizeLast } from 'keshiki-engine/core/memoize';
import { sampleNight } from 'keshiki-engine/core/meteors/night';
import type { Skyglow } from 'keshiki-engine/core/photometry/light-pollution';
import { skyStateAt } from 'keshiki-engine/core/photometry/sky-state';
import { type SolarFlux, solarFluxAt } from 'keshiki-engine/core/photometry/solar-flux';
import { nightStart, timeZoneAt } from 'keshiki-engine/core/time/zone';
import { type Forecast, weatherAt } from 'keshiki-engine/core/weather/forecast';
import { skyglowOf } from 'keshiki-engine/state/light-pollution';
import { type Moment, type Place, siteOf, type TerrainState } from 'keshiki-engine/state/scene';
import { meteorNight } from '../core/planner/meteor-night.ts';
import type { AppState } from './store.ts';

/** 某时刻所属的一夜，以当地正午表示 */
export const startOfNight = memoizeLast((timeMs: number, place: Place) =>
  nightStart(timeMs, timeZoneAt(place.latitude, place.longitude)),
);

export const nightMsOf = ({ timeMs, place }: Pick<Moment, 'timeMs' | 'place'>) =>
  startOfNight(timeMs, place);

/** 自当地正午起一天之内，各时刻看流星的条件 */
export function observe(
  startMs: number,
  place: Place,
  terrain: TerrainState,
  skyglow: Skyglow | null,
  forecast: Forecast | null,
  solarFlux: SolarFlux,
) {
  const site = siteOf({ place, terrain });
  return sampleNight(startMs, 24, (timeMs) =>
    skyStateAt(
      timeMs,
      site,
      skyglow,
      forecast && weatherAt(forecast, timeMs),
      undefined,
      solarFluxAt(solarFlux, timeMs)?.sfu,
    ),
  );
}
const observeTonight = memoizeLast(observe);

/** 今晚各时刻的观测条件 */
export const tonight = (state: AppState) =>
  observeTonight(
    nightMsOf(state),
    state.place,
    state.terrain,
    skyglowOf(state),
    state.layers.weather ? state.forecast.items : null,
    state.solarFlux.items,
  );

const summarize = memoizeLast(
  (samples: ReturnType<typeof observe>, noonMs: number, place: Place, terrain: TerrainState) =>
    meteorNight(samples, noonMs, siteOf({ place, terrain }), terrain.skyline),
);

/** 今晚拍摄流星雨的条件；没有流星雨，或整夜不黑时为 null */
export const meteorNightOf = (state: AppState) =>
  summarize(tonight(state), nightMsOf(state), state.place, state.terrain);
