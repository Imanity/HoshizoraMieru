import { describe, expect, it } from 'vitest';
import { fromHorizontal, toHorizontal } from '../astro/horizontal.ts';
import { angleBetween, RAD } from '../math/vec3.ts';
import {
  cameraView,
  contains,
  fieldOfView,
  npfShutterS,
  outline,
  rule500ShutterS,
  type Sensor,
  trailPixels,
} from './camera.ts';
import { ndcToDirection } from './projection.ts';

const fullFrame: Sensor = { widthMm: 36, heightMm: 24, megapixels: 24 };
const apsC: Sensor = { widthMm: 23.5, heightMm: 15.6, megapixels: 26 };
const landscape = { sensor: fullFrame, focalLengthMm: 24, portrait: false };
const portrait = { ...landscape, portrait: true };

describe('相机视场', () => {
  it('全画幅 24 mm 为 73.7° × 53.1°，竖拍时对调', () => {
    const [across, up] = fieldOfView(landscape);
    expect(across / RAD).toBeCloseTo(73.74, 2);
    expect(up / RAD).toBeCloseTo(53.13, 2);
    expect(fieldOfView(portrait)).toEqual([up, across]);
  });

  it.each([landscape, portrait])('画框四边中点之间的夹角等于视场', (camera) => {
    const view = cameraView(camera, { azimuth: 2, altitude: 0.6, roll: 0.3 });
    const across = angleBetween(ndcToDirection(-1, 0, view), ndcToDirection(1, 0, view));
    const up = angleBetween(ndcToDirection(0, -1, view), ndcToDirection(0, 1, view));
    expect(across).toBeCloseTo(fieldOfView(camera)[0], 10);
    expect(up).toBeCloseTo(fieldOfView(camera)[1], 10);
  });

  it('不倾斜时上边水平居中，顺时针倾斜时上边转向右侧', () => {
    const top = (roll: number) =>
      toHorizontal(
        ndcToDirection(0, 0.1, cameraView(landscape, { azimuth: 1, altitude: 0, roll })),
      );
    expect(top(0)[0]).toBeCloseTo(1, 12);
    expect(top(0.5)[0]).toBeGreaterThan(1);
  });

  it('轮廓上的点都在画面边缘，内外判断正确', () => {
    const view = cameraView(portrait, { azimuth: 3, altitude: 0.4, roll: 0 });
    const points = outline(view, 4);
    expect(points).toHaveLength(16);
    const nudge = (scale: number) =>
      points.map((_, i) => {
        const edge = (i % 4) / 2 - 1;
        const [x, y] = [
          [edge, 1],
          [1, -edge],
          [-edge, -1],
          [-1, edge],
        ][Math.floor(i / 4)];
        return ndcToDirection(x * scale, y * scale, view);
      });
    expect(nudge(0.999).every((direction) => contains(view, direction))).toBe(true);
    expect(nudge(1.001).some((direction) => contains(view, direction))).toBe(false);
    expect(contains(view, fromHorizontal(3 + Math.PI, -0.4))).toBe(false);
  });
});

describe('快门建议', () => {
  it('全画幅 2400 万像素、24 mm f/2.8：NPF 约 11.6 秒，500 法则 20.8 秒', () => {
    // 像素间距 6 µm：(35 × 2.8 + 30 × 6) / 24
    expect(npfShutterS(landscape, 2.8)).toBeCloseTo(278 / 24, 6);
    expect(rule500ShutterS(landscape)).toBeCloseTo(500 / 24, 6);
  });

  it('500 法则按等效焦距折算', () => {
    const ratio = rule500ShutterS({ ...landscape, sensor: apsC }) / rule500ShutterS(landscape);
    expect(ratio).toBeCloseTo(1 / 1.534, 3);
  });

  it('20 秒内，24 mm 画面上的赤道恒星移动约 5.8 个像素', () => {
    // 15.041″ × 20 = 300.8″；每像素 6 µm / 24 mm = 51.6″
    expect(trailPixels(landscape, 20)).toBeCloseTo(300.82 / 51.566, 2);
  });
});
