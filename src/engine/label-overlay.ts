import { BODY_IDS } from '../core/astro/ephemeris.ts';
import { fromHorizontal, toHorizontal } from '../core/astro/horizontal.ts';
import { BODY_NAMES } from '../core/astro/names.ts';
import { RAD, type Vec3 } from '../core/math/vec3.ts';
import { project, toViewSpace } from '../core/optics/projection.ts';
import { skylineAltitude } from '../core/terrain/skyline.ts';
import type { FrameState } from './frame.ts';

const COMPASS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const FONT = '"Segoe UI Variable", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
/** 方位标略低于地平线，落在地景上 */
const COMPASS_ALTITUDE = -1.2 * RAD;

/** 用二维画布绘制文字：清晰、可用系统字体，且不受曝光影响。 */
export class LabelOverlay {
  private readonly context: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建二维画布');
    this.context = context;
  }

  draw(frame: FrameState) {
    const { context, canvas } = this;
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
    }
    context.setTransform(frame.pixelRatio, 0, 0, frame.pixelRatio, 0, 0);
    context.clearRect(0, 0, frame.width, frame.height);
    if (!frame.layers.labels) return;
    context.shadowColor = 'rgb(0 0 0 / 80%)';
    context.shadowBlur = 4;
    this.drawCompass(frame);
    this.drawBodies(frame);
  }

  /** 方向 → CSS 像素；在画面外时返回 null */
  private place(direction: Vec3, { view, width, height, pixelRatio }: FrameState) {
    const plane = project(toViewSpace(direction, view), view.k);
    if (!plane) return null;
    const [x, y] = [plane[0] / view.halfExtent[0], plane[1] / view.halfExtent[1]];
    if (Math.abs(x) > 1.05 || Math.abs(y) > 1.05) return null;
    return [((x + 1) / 2) * (width / pixelRatio), ((1 - y) / 2) * (height / pixelRatio)] as const;
  }

  private drawCompass(frame: FrameState) {
    const { context } = this;
    // 视场越小刻度越密，数字只在刻度较密时出现
    const step = frame.view.fov > 70 * RAD ? 15 : frame.view.fov > 20 * RAD ? 5 : 1;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    for (let degrees = 0; degrees < 360; degrees += step) {
      const at = this.place(fromHorizontal(degrees * RAD, COMPASS_ALTITUDE), frame);
      if (!at) continue;
      const [x, y] = at;
      if (degrees % 45 === 0) {
        const cardinal = degrees % 90 === 0;
        context.font = `600 ${cardinal ? 17 : 13}px ${FONT}`;
        context.fillStyle = cardinal ? '#ffd9a0' : 'rgb(255 217 160 / 70%)';
        context.fillText(COMPASS[degrees / 45], x, y);
      } else if (step < 15 && degrees % (step === 5 ? 15 : 5) === 0) {
        context.font = `12px ${FONT}`;
        context.fillStyle = 'rgb(232 238 252 / 65%)';
        context.fillText(`${degrees}°`, x, y);
      } else {
        context.fillStyle = 'rgb(232 238 252 / 40%)';
        context.fillRect(x - 0.5, y - 3, 1, 6);
      }
    }
  }

  private drawBodies(frame: FrameState) {
    const { context } = this;
    context.textAlign = 'left';
    context.font = `13px ${FONT}`;
    for (const id of BODY_IDS) {
      const { apparent, angularRadius } = frame.bodies[id];
      const [azimuth, altitude] = toHorizontal(apparent);
      if (frame.layers.ground && altitude < skylineAltitude(frame.skyline, azimuth)) continue;
      const at = this.place(apparent, frame);
      if (!at) continue;
      const radius = angularRadius / (frame.view.pixelAngle * frame.pixelRatio);
      const offset = Math.max(6, radius * 0.75) + 5;
      context.fillStyle = 'rgb(232 238 252 / 85%)';
      context.fillText(BODY_NAMES[id], at[0] + offset, at[1] - offset);
    }
  }
}
