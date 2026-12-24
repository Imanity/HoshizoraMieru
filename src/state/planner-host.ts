import { memoizeLast } from 'keshiki-engine/core/memoize';
import type { Host, ShotList } from 'keshiki-engine/state/host';
import { cameraOf } from './meteor-plan.ts';
import { meteorStackOf } from './meteors.ts';
import { changeAim, changeCamera, isMovable, selectShot, shotsOf } from './plan.ts';
import { type AppState, useScene } from './store.ts';

const listShots = memoizeLast(
  (state: AppState): ShotList => ({
    ...shotsOf(state),
    group: state.plan.mode,
    camera: cameraOf(state.plan),
    movable: isMovable(state),
  }),
);

/** 把拍摄计划与流星雨交给引擎 */
export const plannerHost: Host = {
  shots: () => listShots(useScene.getState()),
  selectShot,
  changeAim,
  changeCamera,
  meteors: () => meteorStackOf(useScene.getState()),
};
