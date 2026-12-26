import { DAY_MS, isDark } from 'keshiki-engine/core/astro/night';
import { type SkyObject, sightingOf } from 'keshiki-engine/core/astro/sky-object';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { memoizeLast } from 'keshiki-engine/core/memoize';
import { likelyRange, UNCERTAINTY } from 'keshiki-engine/core/meteors/estimate';
import type { NightSample } from 'keshiki-engine/core/meteors/night';
import {
  busiest,
  cameraRate,
  countOf,
  eyeRate,
  type Rate,
  skyCells,
  totalRates,
} from 'keshiki-engine/core/meteors/rates';
import { peakTime, RADIANTS, SHOWERS, type Shower } from 'keshiki-engine/core/meteors/showers';
import { type Meteor, simulateNight } from 'keshiki-engine/core/meteors/simulate';
import { type Aim, type CameraSetup, cameraView } from 'keshiki-engine/core/optics/camera';
import type { CameraSettings } from 'keshiki-engine/core/photometry/exposure';
import type { Skyline } from 'keshiki-engine/core/terrain/skyline';
import type { MeteorStack } from 'keshiki-engine/state/host';
import { skyglowOf } from 'keshiki-engine/state/light-pollution';
import { apparentPosition, siteOf, type Viewing } from 'keshiki-engine/state/scene';
import { cameraOf, caughtFrom, planEstimate, segmentsOf } from './meteor-plan.ts';
import { observe, startOfNight, tonight } from './night.ts';
import { aimOf, overlookPlan } from './plan.ts';
import { type AppState, flyTo, useScene } from './store.ts';

const HOUR_MS = 3_600_000;
/** 望向辐射点时的高度：辐射点很高时留出地景，不升起时也不看向地下 */
const [LOWEST_VIEW, HIGHEST_VIEW] = [10 * RAD, 35 * RAD];

const watchAll = memoizeLast((samples: NightSample[], skyline: Skyline | null) =>
  totalRates(samples, (sample, stream) => eyeRate(sample, stream, skyline)),
);

/** 今晚各时刻一名观测者每小时看到的流星数 */
export const eyeRatesOf = (state: AppState) => watchAll(tonight(state), state.terrain.skyline);

const eyeCount = memoizeLast((rates: Rate[]) => likelyRange(countOf(rates), UNCERTAINTY.eye));

/** 一名观测者整晚看到的数量，范围 */
export const eyeCountOf = (state: AppState) => eyeCount(eyeRatesOf(state));

const cameraCount = memoizeLast(
  (
    samples: NightSample[],
    camera: CameraSetup,
    aim: Aim,
    settings: CameraSettings,
    skyline: Skyline | null,
  ) => {
    const cells = skyCells(cameraView(camera, aim), skyline);
    const rates = totalRates(samples, (sample, stream) =>
      cameraRate(sample, stream, camera, settings, cells),
    );
    return likelyRange(countOf(rates), UNCERTAINTY.camera);
  },
);

/** 按流星雨计划，或整晚对准画框连续拍摄所记录的数量，范围 */
export const cameraCountOf = (state: AppState) =>
  planEstimate(state)?.total ??
  cameraCount(
    tonight(state),
    cameraOf(state.plan),
    aimOf(state),
    state.cameraSettings,
    state.terrain.skyline,
  );

const simulate = memoizeLast(simulateNight);
const visibleTo = memoizeLast((meteors: Meteor[], viewing: Viewing) =>
  meteors.filter(({ seen, recorded }) => (viewing === 'eye' ? seen : recorded)),
);

/** 今晚的流星堆栈，按时间排列，以及其中要显示的时段 */
export function meteorStackOf(state: AppState): MeteorStack {
  const { terrain, plan, cameraSettings, meteorSeed, meteorSpan, viewing, timeMs } = state;
  const camera = cameraOf(plan);
  const all = simulate(tonight(state), terrain.skyline, camera, cameraSettings, meteorSeed);
  const caught = caughtFrom(state, all);
  return {
    // 规划流星雨时只留下按计划拍到的
    meteors: (viewing === 'camera' && caught?.meteors) || visibleTo(all, viewing),
    traced: caught?.traced ?? null,
    alignment: state.meteorAlignment,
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
 * 正在规划流星雨时，望向那一刻的构图。
 */
export function flyToShower(shower: Shower) {
  const state = useScene.getState();
  const { place, terrain } = state;
  const peak = peakTime(shower, state.timeMs);
  const rates = [-1, 0, 1].flatMap((night) =>
    totalRates(
      observe(
        startOfNight(peak + night * DAY_MS, place),
        place,
        terrain,
        skyglowOf(state),
        null,
        state.solarFlux.items,
      ),
      (sample, stream) => (stream.shower === shower ? eyeRate(sample, stream, terrain.skyline) : 0),
    ),
  );
  const site = siteOf(state);
  const dark = rates.filter(({ timeMs }) => isDark(timeMs, site));
  const timeMs = (busiest(dark) ?? busiest(rates))?.timeMs ?? peak;
  const radiant: SkyObject = RADIANTS[SHOWERS.indexOf(shower)];
  useScene.setState({ timeMs, rate: 0, selection: radiant });
  if (state.framing && segmentsOf(useScene.getState()).length > 0) return overlookPlan();
  const { direction } = sightingOf(radiant, timeMs, site);
  const [azimuth, altitude] = apparentPosition({ place, terrain, timeMs }, direction);
  flyTo({
    azimuth,
    altitude: Math.min(HIGHEST_VIEW, Math.max(LOWEST_VIEW, altitude)),
    fov: radiant.fov,
  });
}
