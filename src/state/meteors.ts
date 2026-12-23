import { DAY_MS, isDark } from '../core/astro/night.ts';
import type { SkyObject } from '../core/astro/sky-object.ts';
import { RAD } from '../core/math/vec3.ts';
import { memoizeLast } from '../core/memoize.ts';
import { likelyRange, UNCERTAINTY } from '../core/meteors/estimate.ts';
import { type NightSample, sampleNight } from '../core/meteors/night.ts';
import {
  busiest,
  cameraRate,
  countOf,
  eyeRate,
  type Rate,
  totalRates,
} from '../core/meteors/rates.ts';
import { peakTime, RADIANTS, SHOWERS, type Shower } from '../core/meteors/showers.ts';
import { type Meteor, simulateNight } from '../core/meteors/simulate.ts';
import { type Aim, type CameraSetup, cameraView } from '../core/optics/camera.ts';
import type { CameraSettings } from '../core/photometry/exposure.ts';
import type { Skyglow } from '../core/photometry/light-pollution.ts';
import { skyStateAt } from '../core/photometry/sky-state.ts';
import type { Skyline } from '../core/terrain/skyline.ts';
import { nightStart, timeZoneAt } from '../core/time/zone.ts';
import { type Forecast, weatherAt } from '../core/weather/forecast.ts';
import { skyglowOf } from './light-pollution.ts';
import { aimOf } from './plan.ts';
import {
  apparentPosition,
  flyTo,
  type Place,
  type SceneState,
  siteOf,
  type TerrainState,
  useScene,
  type Viewing,
} from './scene.ts';

const HOUR_MS = 3_600_000;
/** 望向辐射点时的高度：辐射点很高时留出地景，不升起时也不看向地下 */
const [LOWEST_VIEW, HIGHEST_VIEW] = [10 * RAD, 35 * RAD];

const startOf = memoizeLast((timeMs: number, place: Place) =>
  nightStart(timeMs, timeZoneAt(place.latitude, place.longitude)),
);

const observe = (
  startMs: number,
  place: Place,
  terrain: TerrainState,
  skyglow: Skyglow | null,
  forecast: Forecast | null,
) => {
  const site = siteOf({ place, terrain });
  return sampleNight(startMs, 24, (timeMs) =>
    skyStateAt(timeMs, site, skyglow, forecast && weatherAt(forecast, timeMs)),
  );
};
const observeTonight = memoizeLast(observe);

/** 今晚各时刻的观测条件 */
export const tonight = (state: SceneState) =>
  observeTonight(
    startOf(state.timeMs, state.place),
    state.place,
    state.terrain,
    skyglowOf(state),
    state.layers.weather ? state.forecast.items : null,
  );

const watchAll = memoizeLast((samples: NightSample[], skyline: Skyline | null) =>
  totalRates(samples, (sample, stream) => eyeRate(sample, stream, skyline)),
);

/** 今晚各时刻一名观测者每小时看到的流星数 */
export const eyeRatesOf = (state: SceneState) => watchAll(tonight(state), state.terrain.skyline);

const eyeCount = memoizeLast((rates: Rate[]) => likelyRange(countOf(rates), UNCERTAINTY.eye));

/** 一名观测者整晚看到的数量，范围 */
export const eyeCountOf = (state: SceneState) => eyeCount(eyeRatesOf(state));

const cameraCount = memoizeLast(
  (
    samples: NightSample[],
    camera: CameraSetup,
    aim: Aim,
    settings: CameraSettings,
    skyline: Skyline | null,
  ) => {
    const shot = { view: cameraView(camera, aim), camera, settings };
    const rates = totalRates(samples, (sample, stream) =>
      cameraRate(sample, stream, shot, skyline),
    );
    return likelyRange(countOf(rates), UNCERTAINTY.camera);
  },
);

/** 相机对准画框，整晚连续拍摄所记录的数量，范围 */
export const cameraCountOf = (state: SceneState) =>
  cameraCount(
    tonight(state),
    state.plan.camera,
    aimOf(state),
    state.cameraSettings,
    state.terrain.skyline,
  );

const simulate = memoizeLast(simulateNight);
const visibleTo = memoizeLast((meteors: Meteor[], viewing: Viewing) =>
  meteors.filter(({ seen, recorded }) => (viewing === 'eye' ? seen : recorded)),
);

/** 今晚的流星堆栈，按时间排列，以及其中要显示的时段 */
export function meteorStackOf(state: SceneState) {
  const { terrain, plan, cameraSettings, meteorSeed, meteorSpan, viewing, timeMs } = state;
  const all = simulate(tonight(state), terrain.skyline, plan.camera, cameraSettings, meteorSeed);
  return {
    meteors: visibleTo(all, viewing),
    since: meteorSpan === 'night' ? -Infinity : timeMs - HOUR_MS,
    until: meteorSpan === 'night' ? Infinity : timeMs,
  };
}

/** 换一组随机的流星 */
export const reshuffleMeteors = () =>
  useScene.setState(({ meteorSeed }) => ({ meteorSeed: meteorSeed + 1 }));

/**
 * 跳到该流星雨极大前后最好的时刻，并望向辐射点。
 * 极大可能正值白天，或月光一夜之间相差很大，因此比较相邻的三夜。
 * 市区的夜空本来就亮，晨光初现时目视数量仍在增加，因此优先在全黑的时刻里挑选。
 */
export function flyToShower(shower: Shower) {
  const state = useScene.getState();
  const { place, terrain } = state;
  const peak = peakTime(shower, state.timeMs);
  const rates = [-1, 0, 1].flatMap((night) =>
    totalRates(
      observe(startOf(peak + night * DAY_MS, place), place, terrain, skyglowOf(state), null),
      (sample, stream) => (stream.shower === shower ? eyeRate(sample, stream, terrain.skyline) : 0),
    ),
  );
  const site = siteOf(state);
  const dark = rates.filter(({ timeMs }) => isDark(timeMs, site));
  const timeMs = (busiest(dark) ?? busiest(rates))?.timeMs ?? peak;
  const radiant: SkyObject = RADIANTS[SHOWERS.indexOf(shower)];
  useScene.setState({ timeMs, rate: 0, selection: radiant });
  const { direction } = radiant.sight(timeMs, site);
  const [azimuth, altitude] = apparentPosition({ place, terrain, timeMs }, direction);
  flyTo({
    azimuth,
    altitude: Math.min(HIGHEST_VIEW, Math.max(LOWEST_VIEW, altitude)),
    fov: radiant.fov,
  });
}
