import { fromHorizontal, toHorizontal } from '../core/astro/horizontal.ts';
import { angleBetween, RAD, type Vec3 } from '../core/math/vec3.ts';
import { frameView, ndcToDirection } from '../core/optics/projection.ts';
import { hasModifier, isEditing } from '../state/keyboard.ts';
import { type SkyPointing, useScene } from '../state/scene.ts';

/** 足以看清土星环与金星相位 */
const MIN_FOV = 0.1 * RAD;
const MAX_FOV = 170 * RAD;
const MAX_ALTITUDE = 89.9 * RAD;
/** 惯性与缩放平滑的时间常数，ms */
const INERTIA_MS = 220;
const ZOOM_MS = 90;
/** 按住方向键时每毫秒转过的视场比例 */
const STEER_SPEED = 0.0007;
const KEY_ZOOM = 1.3;
/** 按下后移动不超过此距离（像素）、时长不超过此值（ms）为点击 */
const TAP_DISTANCE = 6;
const TAP_DURATION_MS = 400;

const STEER_KEYS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};
const ZOOM_KEYS: Record<string, number> = {
  '+': 1 / KEY_ZOOM,
  '=': 1 / KEY_ZOOM,
  '-': KEY_ZOOM,
  _: KEY_ZOOM,
};

type Point = [x: number, y: number];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const wrapAngle = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

interface Flight {
  from: SkyPointing;
  to: SkyPointing;
  start: number;
  duration: number;
  /** 途中视场的放大量（对数），距离越远拉得越开 */
  lift: number;
}

/** 拖动、双指与滚轮缩放、方向键、惯性与飞行。只读写 state，不接触渲染。 */
export class SkyControls {
  private readonly events = new AbortController();
  private readonly pointers = new Map<number, Point>();
  /** 单指为触点，双指为中点 */
  private cursor: Point = [0, 0];
  /** 双指间距，单指时为 0 */
  private spread = 0;
  /** 拖动或缩放期间固定在光标下的天空方向 */
  private held: Vec3 = [1, 0, 0];
  private readonly steering = new Set<string>();
  private lastMove = 0;
  /** 单指按下的位置与时刻；移动过远或出现第二指后作废 */
  private tap: { at: Point; since: number } | null = null;
  /** 方位与高度的角速度，弧度/ms */
  private velocity: Point = [0, 0];
  private targetFov: number | null = null;
  private flight: Flight | null = null;

  constructor(
    private readonly element: HTMLElement,
    private readonly invalidate: () => void,
    private readonly onTap: (point: Point) => void,
  ) {
    const options = { signal: this.events.signal };
    element.addEventListener('pointerdown', this.onPointerDown, options);
    element.addEventListener('pointermove', this.onPointerMove, options);
    element.addEventListener('pointerup', this.onPointerUp, options);
    element.addEventListener('pointercancel', this.onPointerUp, options);
    element.addEventListener('wheel', this.onWheel, { ...options, passive: false });
    window.addEventListener('keydown', this.onKeyDown, options);
    window.addEventListener('keyup', this.onKeyUp, options);
    window.addEventListener('blur', this.onBlur, options);
  }

  dispose() {
    this.events.abort();
  }

  /** 推进动画，返回 true 表示尚未静止。 */
  step(now: number, dt: number): boolean {
    this.syncFlight(now);
    if (this.flight) return this.stepFlight(this.flight, now);
    const zooming = this.stepZoom(dt);
    return this.stepMotion(dt) || zooming;
  }

  private stepZoom(dt: number) {
    if (this.targetFov === null) return false;
    const { fov } = useScene.getState().pointing;
    const next = this.targetFov * (fov / this.targetFov) ** Math.exp(-dt / ZOOM_MS);
    const done = Math.abs(Math.log(next / this.targetFov)) < 1e-4;
    this.setPointing({ fov: done ? this.targetFov : next });
    this.holdUnderCursor();
    if (done) this.targetFov = null;
    return true;
  }

  private stepMotion(dt: number) {
    if (this.pointers.size > 0) return false;
    const { azimuth, altitude, fov } = useScene.getState().pointing;
    for (const key of this.steering) {
      const [x, y] = STEER_KEYS[key];
      // 高度越高，同样的方位变化在画面上移动得越少
      if (x) this.velocity[0] = (x * STEER_SPEED * fov) / Math.max(0.15, Math.cos(altitude));
      if (y) this.velocity[1] = y * STEER_SPEED * fov;
    }
    if (Math.hypot(...this.velocity) <= 1e-5 * fov) return false;
    this.setPointing({
      azimuth: azimuth + this.velocity[0] * dt,
      altitude: altitude + this.velocity[1] * dt,
    });
    const decay = Math.exp(-dt / INERTIA_MS);
    this.velocity = [this.velocity[0] * decay, this.velocity[1] * decay];
    return true;
  }

  private syncFlight(now: number) {
    const { destination, pointing } = useScene.getState();
    if (!destination || this.flight?.to === destination) return;
    this.velocity = [0, 0];
    this.targetFov = null;
    const distance = angleBetween(
      fromHorizontal(pointing.azimuth, pointing.altitude),
      fromHorizontal(destination.azimuth, destination.altitude),
    );
    const widest = Math.max(pointing.fov, destination.fov);
    this.flight = {
      from: pointing,
      to: destination,
      start: now,
      duration: reducedMotion.matches ? 0 : 1200 + 700 * distance,
      lift: Math.max(0, Math.log((distance * 1.2) / widest)),
    };
  }

  private stepFlight({ from, to, start, duration, lift }: Flight, now: number) {
    const t = duration ? Math.min(1, (now - start) / duration) : 1;
    const s = easeInOut(t);
    // 分别插值方位与高度，使地平线始终保持水平、不会翻越天顶
    this.setPointing({
      azimuth: from.azimuth + wrapAngle(to.azimuth - from.azimuth) * s,
      altitude: from.altitude + (to.altitude - from.altitude) * s,
      fov: from.fov * (to.fov / from.fov) ** s * Math.exp(lift * Math.sin(Math.PI * s)),
    });
    if (t < 1) return true;
    this.flight = null;
    useScene.setState({ destination: null });
    return false;
  }

  private interrupt() {
    this.flight = null;
    this.velocity = [0, 0];
    if (useScene.getState().destination) useScene.setState({ destination: null });
  }

  private setPointing(change: Partial<SkyPointing>) {
    const next = { ...useScene.getState().pointing, ...change };
    useScene.setState({
      pointing: {
        azimuth: (next.azimuth + 2 * Math.PI) % (2 * Math.PI),
        altitude: clamp(next.altitude, -MAX_ALTITUDE, MAX_ALTITUDE),
        fov: clamp(next.fov, MIN_FOV, MAX_FOV),
      },
    });
  }

  /** 平移天空，使 held 落在光标下。直接加减方位与高度只是近似，迭代几次即收敛到远小于 1 像素。 */
  private holdUnderCursor() {
    const [azimuth, altitude] = toHorizontal(this.held);
    for (let i = 0; i < 4; i++) {
      const [cursorAzimuth, cursorAltitude] = toHorizontal(this.directionAt(this.cursor));
      const { pointing } = useScene.getState();
      this.setPointing({
        azimuth: pointing.azimuth + wrapAngle(azimuth - cursorAzimuth),
        altitude: pointing.altitude + altitude - cursorAltitude,
      });
    }
  }

  private directionAt([x, y]: Point) {
    const { clientWidth, clientHeight } = this.element;
    const { azimuth, altitude, fov } = useScene.getState().pointing;
    const view = { forward: fromHorizontal(azimuth, altitude), fov, k: 1 };
    const frame = frameView(view, clientWidth, clientHeight);
    return ndcToDirection((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2, frame);
  }

  /** 触点增减时重新确定固定点，避免画面跳动。 */
  private regrip() {
    if (this.pointers.size === 0) return;
    this.readPointers();
    this.held = this.directionAt(this.cursor);
  }

  private readPointers() {
    const [a, b = a] = this.pointers.values();
    this.cursor = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    this.spread = Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    this.element.setPointerCapture(event.pointerId);
    this.interrupt();
    this.targetFov = null;
    const at: Point = [event.offsetX, event.offsetY];
    this.pointers.set(event.pointerId, at);
    this.tap = this.pointers.size === 1 ? { at, since: event.timeStamp } : null;
    this.regrip();
    this.lastMove = event.timeStamp;
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, [event.offsetX, event.offsetY]);
    if (this.tap) {
      const [x, y] = this.tap.at;
      // 手指难免轻微晃动，确定是拖动之前画面不跟随
      if (Math.hypot(event.offsetX - x, event.offsetY - y) <= TAP_DISTANCE) return;
      this.tap = null;
    }
    const previousSpread = this.spread;
    this.readPointers();
    const before = useScene.getState().pointing;
    if (previousSpread > 0 && this.spread > 0) {
      // 球极投影中画面宽度正比于 tan(fov/4)
      const extent = (Math.tan(before.fov / 4) * previousSpread) / this.spread;
      this.setPointing({ fov: 4 * Math.atan(extent) });
    }
    this.holdUnderCursor();

    const elapsed = Math.max(1, event.timeStamp - this.lastMove);
    this.lastMove = event.timeStamp;
    const after = useScene.getState().pointing;
    this.velocity =
      this.pointers.size > 1
        ? [0, 0]
        : [
            wrapAngle(after.azimuth - before.azimuth) / elapsed,
            (after.altitude - before.altitude) / elapsed,
          ];
    this.invalidate();
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
    if (
      this.tap &&
      event.type === 'pointerup' &&
      event.timeStamp - this.tap.since < TAP_DURATION_MS
    )
      this.onTap(this.tap.at);
    this.tap = null;
    this.regrip();
    if (event.timeStamp - this.lastMove > 60) this.velocity = [0, 0];
    this.invalidate();
  };

  private readonly onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.zoomAt([event.offsetX, event.offsetY], Math.exp(event.deltaY * 0.0015));
  };

  private zoomAt(cursor: Point, factor: number) {
    this.interrupt();
    const current = this.targetFov ?? useScene.getState().pointing.fov;
    this.targetFov = clamp(current * factor, MIN_FOV, MAX_FOV);
    this.cursor = cursor;
    this.held = this.directionAt(cursor);
    this.invalidate();
  }

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (hasModifier(event) || isEditing(event)) return;
    if (event.key in STEER_KEYS) {
      if (!event.repeat) this.interrupt();
      this.steering.add(event.key);
      this.invalidate();
    } else if (event.key in ZOOM_KEYS) {
      const { clientWidth, clientHeight } = this.element;
      this.zoomAt([clientWidth / 2, clientHeight / 2], ZOOM_KEYS[event.key]);
    } else return;
    event.preventDefault();
  };

  private readonly onKeyUp = (event: KeyboardEvent) => this.steering.delete(event.key);

  private readonly onBlur = () => this.steering.clear();
}
