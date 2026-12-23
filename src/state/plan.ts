import { celestialToHorizontal } from '../core/astro/ephemeris.ts';
import { fromHorizontal } from '../core/astro/horizontal.ts';
import { angleBetween, RAD, wrapAngle } from '../core/math/vec3.ts';
import { memoizeLast } from '../core/memoize.ts';
import type { Aim, CameraSetup } from '../core/optics/camera.ts';
import { type ArchOptions, galacticArch, lowestHorizon, planArch } from '../core/planner/arch.ts';
import {
  flyTo,
  type Moment,
  type SceneState,
  type ShootingPlan,
  siteOf,
  useScene,
} from './scene.ts';

/** 正对天顶时方位无从定义 */
const HIGHEST = 89.9 * RAD;
const OVERVIEW_FOV = 165 * RAD;
export const FOCAL_LENGTH_RANGE_MM = [8, 1200] as const;

const solve = memoizeLast(
  (
    camera: CameraSetup,
    options: ArchOptions,
    place: Moment['place'],
    terrain: Moment['terrain'],
    timeMs: number,
  ) => {
    const arch = galacticArch(celestialToHorizontal(timeMs, siteOf({ place, terrain })));
    return planArch(arch, lowestHorizon(arch, terrain.skyline), camera, options);
  },
);

type Planned = Moment & Pick<SceneState, 'plan'>;

/** 此刻的拱桥拼接方案 */
export const panoramaOf = ({ plan, place, terrain, timeMs }: Planned) =>
  solve(plan.camera, plan.arch, place, terrain, timeMs);

/** 计划中的每一张，按拍摄顺序；selected 为正在查看的一张 */
export function shotsOf(state: Planned) {
  const { mode, aim, tile } = state.plan;
  const aims = mode === 'single' ? [aim] : panoramaOf(state).tiles;
  return { aims, selected: mode === 'single' ? 0 : Math.min(tile, aims.length - 1) };
}

export function aimOf(state: Planned): Aim {
  const { aims, selected } = shotsOf(state);
  return aims[selected];
}

export const changePlan = (change: Partial<ShootingPlan>) =>
  useScene.setState(({ plan }) => ({ plan: { ...plan, ...change } }));

export function changeCamera(change: Partial<CameraSetup>) {
  const camera = { ...useScene.getState().plan.camera, ...change };
  const [shortest, longest] = FOCAL_LENGTH_RANGE_MM;
  camera.focalLengthMm = Math.min(longest, Math.max(shortest, camera.focalLengthMm));
  changePlan({ camera });
}

export function changeAim(change: Partial<Aim>) {
  const { azimuth, altitude, roll } = { ...useScene.getState().plan.aim, ...change };
  changePlan({
    aim: {
      azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI),
      altitude: Math.min(HIGHEST, Math.max(-HIGHEST, altitude)),
      roll: wrapAngle(roll),
    },
  });
}

/** 显示画框。原来的画框靠近画面边缘或在画面外时，移到中央，以免被面板挡住。 */
export function showFraming() {
  const { framing, pointing, plan } = useScene.getState();
  if (framing) return;
  const away = angleBetween(
    fromHorizontal(pointing.azimuth, pointing.altitude),
    fromHorizontal(plan.aim.azimuth, plan.aim.altitude),
  );
  if (away > pointing.fov / 5)
    changeAim({ azimuth: pointing.azimuth, altitude: pointing.altitude });
  useScene.setState({ framing: true });
}

/** 拱桥横跨半圈，拉远以看到全貌；取景器中不动。 */
export function overlookArch() {
  const state = useScene.getState();
  if (state.viewfinder) return;
  const { azimuth, altitude } = panoramaOf(state).arch;
  flyTo({ azimuth, altitude: altitude / 2, fov: OVERVIEW_FOV });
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
