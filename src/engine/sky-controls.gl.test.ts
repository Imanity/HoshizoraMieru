import { afterEach, expect, it } from 'vitest';
import { fromHorizontal } from '../core/astro/horizontal.ts';
import { angleBetween, RAD } from '../core/math/vec3.ts';
import { frameView, ndcToDirection } from '../core/optics/projection.ts';
import { useScene } from '../state/scene.ts';
import { SkyControls } from './sky-controls.ts';

const [WIDTH, HEIGHT] = [1600, 900];
const element = document.createElement('div');
element.style.cssText = `position:fixed;inset:0;width:${WIDTH}px;height:${HEIGHT}px`;
// 合成事件没有真实指针可供捕获
element.setPointerCapture = () => {};
document.body.append(element);
const taps: [number, number][] = [];
const controls = new SkyControls(
  element,
  () => {},
  (point) => taps.push(point),
);

/** 光标处的天空方向，以及画面 */
const skyAt = (x: number, y: number) => {
  const { azimuth, altitude, fov } = useScene.getState().pointing;
  const view = { forward: fromHorizontal(azimuth, altitude), fov, k: 1 };
  const frame = frameView(view, WIDTH, HEIGHT);
  return { direction: ndcToDirection((x / WIDTH) * 2 - 1, 1 - (y / HEIGHT) * 2, frame), frame };
};

const settle = () => {
  let now = 0;
  while (controls.step(now, 16)) now += 16;
};

const pointer = (type: string, pointerId: number, x: number, y: number) =>
  element.dispatchEvent(new PointerEvent(type, { pointerId, clientX: x, clientY: y }));

afterEach(() => useScene.setState(useScene.getInitialState()));

it('滚轮缩放时，光标下的天空保持不动', () => {
  useScene.setState({ pointing: { azimuth: 0.01, altitude: 60 * RAD, fov: 60 * RAD } });
  const cursor = [1200, 250] as const;
  const before = skyAt(...cursor).direction;
  element.dispatchEvent(
    new WheelEvent('wheel', { deltaY: -2500, clientX: cursor[0], clientY: cursor[1] }),
  );
  settle();

  const { direction, frame } = skyAt(...cursor);
  expect(frame.fov / RAD).toBeLessThan(2);
  expect(angleBetween(before, direction) / frame.pixelAngle).toBeLessThan(0.5);
});

it('双指张开时放大，且两指始终压住原来的天空', () => {
  useScene.setState({ pointing: { azimuth: 3, altitude: 0.5, fov: 60 * RAD } });
  pointer('pointerdown', 1, 700, 450);
  pointer('pointerdown', 2, 900, 450);
  const before = skyAt(800, 450).direction;
  pointer('pointermove', 1, 600, 400);
  pointer('pointermove', 2, 1000, 400);

  const { direction, frame } = skyAt(800, 400);
  expect(frame.fov / RAD).toBeCloseTo(4 * (Math.atan(Math.tan(15 * RAD) / 2) / RAD), 6);
  expect(angleBetween(before, direction) / frame.pixelAngle).toBeLessThan(0.5);
  pointer('pointerup', 1, 600, 400);
  pointer('pointerup', 2, 1000, 400);
});

it('原地按下抬起为点击，拖动与双指不算', () => {
  taps.length = 0;
  pointer('pointerdown', 1, 700, 450);
  pointer('pointermove', 1, 703, 452);
  pointer('pointerup', 1, 703, 452);
  expect(taps).toEqual([[700, 450]]);

  pointer('pointerdown', 1, 700, 450);
  pointer('pointermove', 1, 760, 450);
  pointer('pointerup', 1, 700, 450);
  pointer('pointerdown', 1, 700, 450);
  pointer('pointerdown', 2, 900, 450);
  pointer('pointerup', 2, 900, 450);
  pointer('pointerup', 1, 700, 450);
  expect(taps).toHaveLength(1);
});

it('方向键转动视线，焦点在输入框时不响应', () => {
  const { azimuth } = useScene.getState().pointing;
  const press = (target: EventTarget, type: string) =>
    target.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', bubbles: true }));

  const input = document.body.appendChild(document.createElement('input'));
  press(input, 'keydown');
  settle();
  expect(useScene.getState().pointing.azimuth).toBe(azimuth);
  input.remove();

  press(document.body, 'keydown');
  controls.step(0, 16);
  press(document.body, 'keyup');
  settle();
  expect(useScene.getState().pointing.azimuth).toBeGreaterThan(azimuth);
});

it('飞行结束时准确到达目标', () => {
  const destination = { azimuth: 4.65, altitude: -0.5, fov: 0.2 };
  useScene.setState({ destination });
  settle();

  const { pointing } = useScene.getState();
  expect(pointing.azimuth).toBeCloseTo(destination.azimuth, 9);
  expect(pointing.altitude).toBeCloseTo(destination.altitude, 9);
  expect(pointing.fov).toBeCloseTo(destination.fov, 9);
  expect(useScene.getState().destination).toBeNull();
});
