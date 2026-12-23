import { fromHorizontal } from '../core/astro/horizontal.ts';
import { RAD, wrapAngle } from '../core/math/vec3.ts';
import { type CameraSetup, imageSize } from '../core/optics/camera.ts';
import { fovOfExtent, frameView, planeHalfExtent } from '../core/optics/projection.ts';
import { aimOf, changeAim, changeCamera, FOCAL_LENGTH_RANGE_MM } from '../state/plan.ts';
import { type SceneState, type SkyPointing, useScene } from '../state/scene.ts';

/** 足以看清土星环与金星相位 */
const MIN_FOV = 0.1 * RAD;
const MAX_FOV = 170 * RAD;
const MAX_ALTITUDE = 89.9 * RAD;
/** 取景器中，照片占窗口宽或高的比例；四周留给底栏与面板 */
const FINDER_FILL = 0.76;
const TRANSITION_MS = 700;

export interface Size {
  width: number;
  height: number;
}

/** 画面的视角。k 为投影参数：浏览时为 1（球极），取景器中为 0（直线，与镜头一致） */
export interface Viewpoint extends SkyPointing {
  k: number;
  roll: number;
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 取景器中，窗口长边的一半相当于传感器上的多少毫米 */
function windowReachMm(camera: CameraSetup, { width, height }: Size) {
  const [across, up] = imageSize(camera);
  const pixelsPerMm = FINDER_FILL * Math.min(width / across, height / up);
  return Math.max(width, height) / 2 / pixelsPerMm;
}

const finderFov = (camera: CameraSetup, size: Size) =>
  fovOfExtent(windowReachMm(camera, size) / camera.focalLengthMm, 0);

/** 浏览时为视线与视场，取景器中为相机所见 */
export function viewpointOf(state: SceneState, size: Size): Viewpoint {
  return state.viewfinder
    ? { ...aimOf(state), fov: finderFov(state.plan.camera, size), k: 0 }
    : { ...state.pointing, k: 1, roll: 0 };
}

export const viewFrom = ({ azimuth, altitude, fov, k, roll }: Viewpoint, size: Size) =>
  frameView({ forward: fromHorizontal(azimuth, altitude), fov, k, roll }, size.width, size.height);

export function fovLimits({ viewfinder, plan: { camera } }: SceneState, size: Size) {
  if (!viewfinder) return [MIN_FOV, MAX_FOV] as const;
  const [shortest, longest] = FOCAL_LENGTH_RANGE_MM;
  const at = (focalLengthMm: number) => finderFov({ ...camera, focalLengthMm }, size);
  return [at(longest), at(shortest)] as const;
}

/** 平移与缩放：浏览时移动视线；取景器中转动相机、改变焦距。拱桥各张的指向由求解得出，不能转动。 */
export function steer(change: Partial<SkyPointing>, size: Size) {
  const { viewfinder, pointing, plan } = useScene.getState();
  if (viewfinder) {
    const { fov, ...aim } = change;
    if (fov !== undefined)
      changeCamera({ focalLengthMm: windowReachMm(plan.camera, size) / planeHalfExtent(fov, 0) });
    if (plan.mode === 'single') changeAim(aim);
    return;
  }
  const { azimuth, altitude, fov } = { ...pointing, ...change };
  useScene.setState({
    pointing: {
      azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI),
      altitude: clamp(altitude, -MAX_ALTITUDE, MAX_ALTITUDE),
      fov: clamp(fov, MIN_FOV, MAX_FOV),
    },
  });
}

const blend = (from: Viewpoint, to: Viewpoint, s: number): Viewpoint => ({
  azimuth: from.azimuth + wrapAngle(to.azimuth - from.azimuth) * s,
  altitude: from.altitude + (to.altitude - from.altitude) * s,
  fov: from.fov * (to.fov / from.fov) ** s,
  k: from.k + (to.k - from.k) * s,
  roll: from.roll + wrapAngle(to.roll - from.roll) * s,
});

/** 进出取景器、切换到另一张时，从当前画面平滑过渡，投影也随之连续变化。途中可再次切换。 */
export function createTransition() {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let scene = '';
  let start = Number.NEGATIVE_INFINITY;
  let from: Viewpoint | null = null;
  let shown: Viewpoint | null = null;
  return (state: SceneState, size: Size, now: number) => {
    const target = viewpointOf(state, size);
    const { mode, tile } = state.plan;
    const next = state.viewfinder ? `${mode} ${tile}` : 'browse';
    if (next !== scene) {
      scene = next;
      from = shown;
      start = now;
    }
    const progress = reducedMotion.matches ? 1 : Math.min(1, (now - start) / TRANSITION_MS);
    const moving = from !== null && progress < 1;
    shown = from && moving ? blend(from, target, easeInOut(progress)) : target;
    return { viewpoint: shown, moving };
  };
}
