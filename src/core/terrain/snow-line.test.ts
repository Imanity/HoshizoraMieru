import { describe, expect, it } from 'vitest';
import type { ElevationWindow } from './elevation-map.ts';
import { analyseSnow, completeSnow } from './snow-line.ts';
import { BARE, SNOW, UNSEEN } from './snow-survey.ts';

const SIZE = 200;
const SPACING_M = 80;
/** 东西走向的山脊与山谷，南北坡各约 30°，海拔 2000–4000 m，并向东缓缓升高 */
const heights = Int16Array.from({ length: SIZE * SIZE }, (_, i) => {
  const [x, y] = [i % SIZE, Math.floor(i / SIZE)];
  const phase = Math.abs(((y + 50) % 100) - 50);
  return 2_000 + phase * SPACING_M * Math.tan(Math.PI / 6) * 0.8 + x;
});
const window: ElevationWindow = {
  zoom: 10,
  left: 0,
  top: 0,
  size: SIZE,
  spacingM: SPACING_M,
  heights,
};
/** 行号向南增加：海拔随行号降低处为北坡的反面 */
const facesNorth = (i: number) => heights[i + SIZE] > heights[i];
const paint = (isSnowy: (i: number) => boolean) =>
  Uint8Array.from(heights, (_, i) => (isSnowy(i) ? SNOW : BARE));
const kindOf = (ground: Uint8Array) => analyseSnow(window, ground)?.pattern.kind;

/** 可重复的伪随机数，0–1 */
const noise = (i: number) => {
  const value = Math.sin(i * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

describe('雪线', () => {
  it('还原南北坡各自的雪线', () => {
    // 边界处留 ±100 m 的过渡，与实际情况相仿
    const ground = paint(
      (i) => heights[i] + 200 * (noise(i) - 0.5) > (facesNorth(i) ? 2_700 : 3_300),
    );
    const pattern = analyseSnow(window, ground)?.pattern;
    if (pattern?.kind !== 'line') throw new Error('应有雪线');
    expect(pattern.elevationM).toBeGreaterThan(2_850);
    expect(pattern.elevationM).toBeLessThan(3_150);
    expect(Math.abs((pattern.northM ?? 0) - 2_700)).toBeLessThan(150);
    expect(Math.abs((pattern.southM ?? 0) - 3_300)).toBeLessThan(150);
  });

  it('没有雪、到处是雪、与海拔无关的雪，都不给出雪线', () => {
    expect(kindOf(paint(() => false))).toBe('none');
    expect(kindOf(paint(() => true))).toBe('everywhere');
    expect(kindOf(paint((i) => noise(i) < 0.4))).toBe('scattered');
  });

  it('看清的太少时不下结论', () => {
    expect(analyseSnow(window, new Uint8Array(SIZE * SIZE))).toBeNull();
  });
});

describe('补全看不清的部分', () => {
  it('看清的照实，没看清的按海拔推算', () => {
    const isSnowy = (i: number) => heights[i] > 3_000;
    const ground = paint(isSnowy);
    const hidden = (i: number) => Math.floor(i / 25) % 4 === 0;
    const partial = ground.map((state, i) => (hidden(i) ? UNSEEN : state));
    const analysis = analyseSnow(window, partial);
    if (!analysis) throw new Error('应能分析');
    const cover = completeSnow(window, partial, analysis.model);
    let [wrong, guessed] = [0, 0];
    cover.forEach((value, i) => {
      if (!hidden(i)) expect(value).toBe(isSnowy(i) ? 255 : 0);
      else {
        guessed++;
        if (value > 127 !== isSnowy(i)) wrong++;
      }
    });
    expect(wrong / guessed).toBeLessThan(0.02);
  });
});
