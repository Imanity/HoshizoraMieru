import { toHorizontal } from '../../core/astro/horizontal.ts';
import { GALACTIC_CENTER } from '../../core/astro/sky-object.ts';
import { angleBetween, combine, RAD, type Vec3, wrapAngle } from '../../core/math/vec3.ts';
import { contains, outline } from '../../core/optics/camera.ts';
import { ndcToDirection, type ViewFrame } from '../../core/optics/projection.ts';
import { aimOf, changeAim } from '../../state/plan.ts';
import { useScene } from '../../state/scene.ts';
import type { FrameState, Shots } from '../frame.ts';
import type { Point, SkyProjector } from './sky-projector.ts';

/** 暖色，与偏冷的星座、网格区分；与界面的 --warm 相同 */
const warm = (percent: number) => `rgb(255 217 160 / ${percent}%)`;
const FONT = '"Segoe UI Variable", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
/** 把手的可触范围，像素 */
const REACH = 22;
const EDGE_REACH = 9;
/** 旋转把手到上边的距离 */
const STEM = 30;
/** 靠近到此距离以内即吸附，像素 */
const SNAP = 12;
/** 倾角接近水平或竖直时吸附 */
const LEVEL = 3 * RAD;
/** 画框在屏幕上小于此宽度时不标序号，像素 */
const SMALLEST_NUMBERED = 44;
/** 取景器中画面以外的部分压暗的程度 */
const MASK = 0.8;

type Grip = 'move' | 'roll';

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function distanceToSegment(point: Point, a: Point, b: Point) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length && ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length;
  const share = Math.min(1, Math.max(0, t));
  return distance(point, [a[0] + dx * share, a[1] + dy * share]);
}

/** 屏幕上由 center 指向 at 的方向，自上方起顺时针 */
const bearing = (center: Point, at: Point) => Math.atan2(at[0] - center[0], center[1] - at[1]);

/** 相机的画框：绘制、拖动、旋转与点选。画框按直线投影拍摄，在天空中边缘弯曲。 */
export class ShotFrames {
  private hovered: number | null = null;
  private grip: Grip | null = null;
  private snapped = false;

  constructor(private readonly sky: SkyProjector) {}

  draw(context: CanvasRenderingContext2D, { shots, view }: FrameState) {
    if (!shots) return;
    if (view.k < 1) this.drawMask(context, shots, view);
    if (shots.views.length > 1 && !shots.viewfinder) this.drawPanorama(context, shots, view);
    const selected = shots.views[shots.selected];
    this.strokeFrame(context, selected, view, warm(95), 1.75);
    this.drawThirds(context, selected);
    if (shots.movable) this.drawHandles(context, selected);
  }

  /** 按下处有把手时，返回拖动的处理。landmarks 为可吸附的天体在画面上的位置。 */
  grab(point: Point, shots: Shots, landmarks: Point[]) {
    const grip = this.gripAt(point, shots);
    const center = grip && this.sky.toScreen(shots.views[0].forward);
    if (!grip || !center) return null;
    this.grip = grip;
    return grip === 'move'
      ? this.dragCenter(point, center, landmarks)
      : this.dragRoll(point, center);
  }

  /** 返回光标样式；空字符串为默认 */
  hover(point: Point | null, shots: Shots | null) {
    this.snapped = false;
    this.grip = point && shots && this.gripAt(point, shots);
    this.hovered = point && shots && this.tileAt(point, shots);
    return this.grip === 'move' ? 'move' : this.grip === 'roll' ? 'alias' : '';
  }

  /** 拱桥中该处所属的一张；重叠处取中心最近的 */
  tileAt(point: Point, { views, viewfinder }: Shots) {
    if (views.length < 2 || viewfinder) return null;
    const direction = this.sky.toDirection(point);
    const offsets = views.map((view) =>
      contains(view, direction) ? angleBetween(view.forward, direction) : Number.POSITIVE_INFINITY,
    );
    const nearest = Math.min(...offsets);
    return Number.isFinite(nearest) ? offsets.indexOf(nearest) : null;
  }

  private gripAt(point: Point, { views: [view], movable }: Shots): Grip | null {
    if (!movable) return null;
    const { center, knob } = this.handles(view);
    if (knob && distance(point, knob) < REACH) return 'roll';
    if (center && distance(point, center) < REACH) return 'move';
    const edge = this.project(view);
    const onEdge = edge?.some(
      (at, i) => distanceToSegment(point, at, edge[(i + 1) % edge.length]) < EDGE_REACH,
    );
    return onEdge ? 'move' : null;
  }

  private dragCenter(from: Point, center: Point, landmarks: Point[]) {
    const targets = [...landmarks, ...this.galacticCenter()];
    return ([x, y]: Point) => {
      const wanted: Point = [center[0] + x - from[0], center[1] + y - from[1]];
      const target = targets.find((at) => distance(at, wanted) < SNAP);
      const [azimuth, altitude] = toHorizontal(this.sky.toDirection(target ?? wanted));
      const level = !target && Math.abs(altitude) < SNAP * this.sky.pixelAngle;
      this.snapped = target !== undefined || level;
      changeAim({ azimuth, altitude: level ? 0 : altitude });
    };
  }

  /** 球极投影保角，屏幕上转过的角度就是相机转过的角度 */
  private dragRoll(from: Point, center: Point) {
    const start = aimOf(useScene.getState()).roll - bearing(center, from);
    return (point: Point) => {
      const roll = start + bearing(center, point);
      const upright = Math.round(roll / (Math.PI / 2)) * (Math.PI / 2);
      this.snapped = Math.abs(roll - upright) < LEVEL;
      changeAim({ roll: wrapAngle(this.snapped ? upright : roll) });
    };
  }

  private galacticCenter(): Point[] {
    const at = this.sky.place(this.sky.locate(GALACTIC_CENTER.direction).apparent);
    return at ? [at] : [];
  }

  /** 画框的轮廓；有一部分在视线背后而无法投影时为 null */
  private project(view: ViewFrame): Point[] | null {
    const points = outline(view).map((direction) => this.sky.toScreen(direction));
    return points.every((point) => point !== null) ? points : null;
  }

  private handles(view: ViewFrame) {
    const center = this.sky.toScreen(view.forward);
    const top = this.sky.toScreen(ndcToDirection(0, 1, view));
    if (!center || !top) return { center, top: null, knob: null };
    const reach = 1 + STEM / Math.max(1, distance(center, top));
    const knob: Point = [
      center[0] + (top[0] - center[0]) * reach,
      center[1] + (top[1] - center[1]) * reach,
    ];
    return { center, top, knob };
  }

  /** 把画框加入路径；画框包含视线正后方时，它在屏幕上是轮廓以外的部分 */
  private trace(context: CanvasRenderingContext2D, shot: ViewFrame, view: ViewFrame) {
    const points = this.project(shot);
    if (!points) return false;
    context.beginPath();
    context.moveTo(...points[0]);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.closePath();
    const behind = combine([-1, view.forward]);
    return { insideOut: contains(shot, behind) };
  }

  private strokeFrame(
    context: CanvasRenderingContext2D,
    shot: ViewFrame,
    view: ViewFrame,
    color: string,
    width: number,
  ) {
    if (!this.trace(context, shot, view)) return;
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  private fillFrame(
    context: CanvasRenderingContext2D,
    shot: ViewFrame,
    view: ViewFrame,
    color: string,
  ) {
    const path = this.trace(context, shot, view);
    if (!path) return;
    if (path.insideOut) context.rect(0, 0, this.sky.width, this.sky.height);
    context.fillStyle = color;
    context.fill('evenodd');
  }

  /** 取景器：压暗照片以外的部分，随投影过渡渐显 */
  private drawMask(context: CanvasRenderingContext2D, shots: Shots, view: ViewFrame) {
    const path = this.trace(context, shots.views[shots.selected], view);
    if (!path) return;
    if (!path.insideOut) context.rect(0, 0, this.sky.width, this.sky.height);
    context.fillStyle = `rgb(3 5 10 / ${100 * MASK * (1 - view.k)}%)`;
    context.fill('evenodd');
  }

  /** 各张叠加后，重叠处自然加深 */
  private drawPanorama(context: CanvasRenderingContext2D, shots: Shots, view: ViewFrame) {
    for (const [i, shot] of shots.views.entries()) {
      const emphasized = i === shots.selected || i === this.hovered;
      this.fillFrame(context, shot, view, warm(emphasized ? 14 : 7));
      this.strokeFrame(context, shot, view, warm(i === this.hovered ? 85 : 40), 1);
    }
    this.drawRoute(context, shots.views);
    for (const [i, shot] of shots.views.entries())
      this.drawNumber(context, shot, i, i === shots.selected);
    if (this.hovered !== null && this.hovered < shots.views.length)
      this.drawPointing(context, shots.views[this.hovered]);
  }

  /** 拍摄顺序 */
  private drawRoute(context: CanvasRenderingContext2D, views: ViewFrame[]) {
    const centers = views.map(({ forward }) => this.sky.toScreen(forward));
    context.beginPath();
    for (const [i, to] of centers.entries()) {
      const from = centers[i - 1];
      // 相邻两张分居画面背后两侧时，连线会横穿画面
      if (!from || !to || distance(from, to) > this.sky.width) continue;
      context.moveTo(...from);
      context.lineTo(...to);
    }
    context.setLineDash([3, 5]);
    context.strokeStyle = warm(45);
    context.lineWidth = 1;
    context.stroke();
    context.setLineDash([]);
  }

  private drawNumber(
    context: CanvasRenderingContext2D,
    shot: ViewFrame,
    index: number,
    selected: boolean,
  ) {
    const center = this.sky.place(shot.forward);
    const side = this.sky.toScreen(ndcToDirection(1, 0, shot));
    if (!center || !side || 2 * distance(center, side) < SMALLEST_NUMBERED) return;
    context.beginPath();
    context.arc(...center, 11, 0, 2 * Math.PI);
    context.fillStyle = selected ? warm(95) : 'rgb(10 14 26 / 72%)';
    context.fill();
    context.strokeStyle = warm(70);
    context.lineWidth = 1;
    context.stroke();
    this.write(context, String(index + 1), center, selected ? '#161a26' : warm(95), 600);
  }

  private drawPointing(context: CanvasRenderingContext2D, { forward }: ViewFrame) {
    const center = this.sky.place(forward);
    if (!center) return;
    const [azimuth, altitude] = toHorizontal(forward).map((angle) => (angle / RAD).toFixed(1));
    const at: Point = [center[0], center[1] + 26];
    const text = `方位 ${azimuth}°  高度 ${altitude.replace('-', '−')}°`;
    context.lineWidth = 3;
    context.strokeStyle = 'rgb(4 8 18 / 70%)';
    this.write(context, text, at, warm(100), 500, true);
  }

  private write(
    context: CanvasRenderingContext2D,
    text: string,
    at: Point,
    color: string,
    weight: number,
    outlined = false,
  ) {
    context.font = `${weight} 12px ${FONT}`;
    context.letterSpacing = '0px';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    if (outlined) context.strokeText(text, at[0], at[1] + 0.5);
    context.fillStyle = color;
    context.fillText(text, at[0], at[1] + 0.5);
  }

  /** 三分线 */
  private drawThirds(context: CanvasRenderingContext2D, shot: ViewFrame) {
    context.beginPath();
    for (const third of [-1 / 3, 1 / 3]) {
      this.traceLine(context, (t) => ndcToDirection(third, t, shot));
      this.traceLine(context, (t) => ndcToDirection(t, third, shot));
    }
    context.strokeStyle = warm(22);
    context.lineWidth = 1;
    context.stroke();
  }

  /** t 由 −1 到 1 */
  private traceLine(context: CanvasRenderingContext2D, along: (t: number) => Vec3) {
    const points = Array.from({ length: 17 }, (_, i) => this.sky.toScreen(along(i / 8 - 1)));
    for (const [i, to] of points.entries()) {
      const from = points[i - 1];
      if (!from || !to) continue;
      context.moveTo(...from);
      context.lineTo(...to);
    }
  }

  private drawHandles(context: CanvasRenderingContext2D, shot: ViewFrame) {
    const { center, top, knob } = this.handles(shot);
    if (!center || !top || !knob) return;
    context.lineWidth = 1.5;
    context.strokeStyle = warm(90);
    context.beginPath();
    context.moveTo(...top);
    context.lineTo(...knob);
    context.stroke();
    const dot = (at: Point, radius: number, active: boolean) => {
      context.beginPath();
      context.arc(...at, radius, 0, 2 * Math.PI);
      context.fillStyle = active ? warm(90) : 'rgb(10 14 26 / 55%)';
      context.fill();
      context.stroke();
    };
    dot(knob, 6, this.grip === 'roll');
    dot(center, this.grip === 'move' ? 7 : 5, this.snapped || this.grip === 'move');
  }
}
