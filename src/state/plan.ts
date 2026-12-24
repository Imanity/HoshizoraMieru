import { fromHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { angleBetween, RAD } from 'keshiki-engine/core/math/vec3';
import { memoizeLast } from 'keshiki-engine/core/memoize';
import {
  type Aim,
  type CameraSetup,
  fieldOfView,
  limitCamera,
  normalizeAim,
} from 'keshiki-engine/core/optics/camera';
import { type Moment, siteOf } from 'keshiki-engine/state/scene';
import type { ArchOptions } from '../core/planner/arch.ts';
import { panoramaAt } from '../core/planner/panorama-schedule.ts';
import { middleOf } from '../core/planner/segments.ts';
import {
  cameraOf,
  currentSegment,
  meteorShots,
  numbered,
  type PlannedShots,
  reaimCurrent,
  segmentsOf,
  selectMeteorShot,
} from './meteor-plan.ts';
import { type AppState, flyTo, type ShootingPlan, useScene } from './store.ts';

const OVERVIEW_FOV = 165 * RAD;
/** 查看流星雨计划时，视角的高度范围、最小的视场，以及视场为画框的几倍 */
const VIEW_ALTITUDE = [15 * RAD, 50 * RAD] as const;
const NARROWEST_VIEW = 90 * RAD;
const AROUND = 1.6;

const solve = memoizeLast(
  (
    camera: CameraSetup,
    options: ArchOptions,
    place: Moment['place'],
    terrain: Moment['terrain'],
    timeMs: number,
  ) => panoramaAt(timeMs, siteOf({ place, terrain }), terrain.skyline, camera, options),
);

type Planned = Moment & Pick<AppState, 'plan'>;

/** 此刻的拱桥拼接方案 */
export const panoramaOf = ({ plan, place, terrain, timeMs }: Planned) =>
  solve(plan.camera, plan.arch, place, terrain, timeMs);

/** 计划中的每一张，按拍摄顺序。今晚没有流星雨时，按单张处理 */
export const shotsOf = memoizeLast((state: AppState): PlannedShots => {
  const { mode, aim, tile } = state.plan;
  if (mode === 'arch') {
    const { tiles } = panoramaOf(state);
    return numbered(tiles, Math.min(tile, tiles.length - 1));
  }
  return meteorShots(state) ?? numbered([aim], 0);
});

/** 切换到第 index 张 */
export function selectShot(index: number) {
  if (useScene.getState().plan.mode === 'arch') changePlan({ tile: index });
  else selectMeteorShot(index);
}

/** 拼接中各张的指向由求解得出，不能单独调整 */
export const isMovable = (state: AppState) =>
  state.plan.mode !== 'arch' && currentSegment(state)?.purpose !== 'panorama';

export function aimOf(state: AppState): Aim {
  const { aims, selected } = shotsOf(state);
  return aims[selected];
}

export const changePlan = (change: Partial<ShootingPlan>) =>
  useScene.setState(({ plan }) => ({ plan: { ...plan, ...change } }));

export const changeCamera = (change: Partial<CameraSetup>) =>
  changePlan({ camera: limitCamera({ ...useScene.getState().plan.camera, ...change }) });

export function changeAim(change: Partial<Aim>) {
  const aim = normalizeAim({ ...aimOf(useScene.getState()), ...change });
  if (!reaimCurrent(aim)) changePlan({ aim });
}

/** 换用另一套相机；没有指定宽高比的，用整个画幅 */
export const chooseCamera = (camera: CameraSetup) => changeCamera({ aspect: undefined, ...camera });

/** 显示画框。单张的画框靠近画面边缘或在画面外时，移到中央，以免被面板挡住。 */
export function showFraming() {
  const { framing, pointing, plan } = useScene.getState();
  if (framing) return;
  useScene.setState({ framing: true });
  if (plan.mode !== 'single') return;
  const away = angleBetween(
    fromHorizontal(pointing.azimuth, pointing.altitude),
    fromHorizontal(plan.aim.azimuth, plan.aim.altitude),
  );
  if (away > pointing.fov / 5)
    changeAim({ azimuth: pointing.azimuth, altitude: pointing.altitude });
}

/** 拱桥横跨半圈，拉远以看到全貌；取景器中不动。 */
export function overlookArch() {
  const state = useScene.getState();
  if (state.viewfinder) return;
  const { azimuth, altitude } = panoramaOf(state).arch;
  flyTo({ azimuth, altitude: altitude / 2, fov: OVERVIEW_FOV });
}

/** 看清此刻一段的画框及其四周；拍底图时看到整条拱桥 */
export function overlookPlan() {
  const state = useScene.getState();
  const current = currentSegment(state);
  if (state.viewfinder || !current) return;
  const { azimuth, altitude } = aimOf(state);
  const frame = Math.max(...fieldOfView(cameraOf(state.plan)));
  const [lowest, highest] = VIEW_ALTITUDE;
  flyTo({
    azimuth,
    altitude: Math.min(highest, Math.max(lowest, altitude)),
    fov:
      current.purpose === 'panorama'
        ? OVERVIEW_FOV
        : Math.min(OVERVIEW_FOV, Math.max(NARROWEST_VIEW, AROUND * frame)),
  });
}

/** 跳到流星雨计划第 index 段的中点，并望向它的构图 */
export function selectSegment(index: number) {
  const { span } = segmentsOf(useScene.getState())[index];
  useScene.setState({ timeMs: middleOf(span), rate: 0 });
  overlookPlan();
}

/** 开始规划流星雨；此刻不在计划之内时，跳到第一段等流星的时间 */
export function planMeteorNight() {
  useScene.setState(({ plan, layers }) => ({
    plan: { ...plan, mode: 'meteors' },
    layers: { ...layers, meteors: true },
  }));
  const state = useScene.getState();
  const segments = segmentsOf(state);
  if (segments.length === 0) return;
  const isUnderWay = segments.some(
    ({ span: [from, to] }) => state.timeMs >= from && state.timeMs < to,
  );
  if (isUnderWay) overlookPlan();
  else selectSegment(segments.findIndex(({ purpose }) => purpose === 'meteors'));
}

/** 进出取景器；离开后，画框位于画面中央。 */
export function toggleViewfinder() {
  const state = useScene.getState();
  const { azimuth, altitude } = aimOf(state);
  useScene.setState(
    state.viewfinder
      ? { viewfinder: false, pointing: { ...state.pointing, azimuth, altitude } }
      : { viewfinder: true, framing: true, destination: null },
  );
}
