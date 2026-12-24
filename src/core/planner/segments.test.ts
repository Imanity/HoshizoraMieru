import { celestialToHorizontal } from 'keshiki-engine/core/astro/ephemeris';
import { fromHorizontal } from 'keshiki-engine/core/astro/horizontal';
import type { Span } from 'keshiki-engine/core/astro/passage';
import { rotateInverse } from 'keshiki-engine/core/math/mat3';
import { angleBetween, RAD } from 'keshiki-engine/core/math/vec3';
import { siteAt } from 'keshiki-engine/core/meteors/night.fixture';
import type { Aim } from 'keshiki-engine/core/optics/camera';
import { describe, expect, test } from 'vitest';
import {
  aimAt,
  carry,
  type Framing,
  middleOf,
  moveEdge,
  reaim,
  removeSegment,
  type Segment,
  segmentAt,
  splitSegment,
  swapWithNext,
} from './segments.ts';

const MINUTE = 60_000;
const START = Date.UTC(2027, 7, 13, 14);
const site = siteAt(31, 103, 3500);
const at = (minutes: number) => START + minutes * MINUTE;
const LIMITS: Span = [at(-60), at(600)];

const framing = (
  from: number,
  to: number,
  tint = 0,
  guide: Framing['guide'] = 'stars',
): Framing => ({
  purpose: 'meteors',
  span: [at(from), at(to)],
  guide,
  aim: { azimuth: 40 * RAD, altitude: 35 * RAD, roll: 0 },
  tint,
});
const base = (from: number, to: number): Segment => ({
  purpose: 'panorama',
  span: [at(from), at(to)],
});

/** 某时刻的指向所对准的星空，J2000 */
const starsAt = ({ azimuth, altitude }: Aim, timeMs: number) =>
  rotateInverse(celestialToHorizontal(timeMs, site), fromHorizontal(azimuth, altitude));
const targetOf = (segment: Segment) =>
  segment.purpose === 'panorama' ? null : starsAt(segment.aim, middleOf(segment.span));
const spansOf = (segments: Segment[]) =>
  segments.map(({ span }) => span.map((time) => (time - START) / MINUTE));

describe('指向随星空移动', () => {
  const aim: Aim = { azimuth: 40 * RAD, altitude: 35 * RAD, roll: 12 * RAD };

  test('换算到另一时刻仍对准同一颗星，换算回来不变', () => {
    const later = carry(aim, at(0), at(180), site);
    expect(angleBetween(starsAt(aim, at(0)), starsAt(later, at(180)))).toBeLessThan(1e-9);
    const back = carry(later, at(180), at(0), site);
    for (const key of ['azimuth', 'altitude', 'roll'] as const)
      expect(back[key]).toBeCloseTo(aim[key], 9);
  });

  test('只有赤道仪带动时，指向随时刻改变；时段以外停在最近的一端', () => {
    const [fixed, tracked] = [framing(0, 120, 0, 'ground'), framing(0, 120, 0, 'tracker')];
    expect(aimAt(fixed, at(90), site)).toEqual(fixed.aim);
    const now = aimAt(tracked, at(90), site);
    expect(angleBetween(starsAt(now, at(90)), starsAt(tracked.aim, at(60)))).toBeLessThan(1e-9);
    expect(aimAt(tracked, at(500), site)).toEqual(aimAt(tracked, at(120), site));
  });

  test('跟踪途中调整构图，此刻正好朝向所选的方向', () => {
    const chosen: Aim = { azimuth: 80 * RAD, altitude: 50 * RAD, roll: 0 };
    const now = aimAt(reaim(framing(0, 120, 0, 'tracker'), chosen, at(100), site), at(100), site);
    expect(now.azimuth).toBeCloseTo(chosen.azimuth, 9);
    expect(now.altitude).toBeCloseTo(chosen.altitude, 9);
    expect(now.roll).toBeCloseTo(0, 9);
  });
});

describe('编辑时段', () => {
  const plan = [framing(0, 60, 0), framing(60, 180, 1), base(180, 200), framing(230, 300, 2)];

  test('相接的边界一起移动，两侧各至少留 5 分钟，仍对准原来的星空', () => {
    const moved = moveEdge(plan, 0, 1, at(90), LIMITS, site);
    expect(spansOf(moved).slice(0, 2)).toEqual([
      [0, 90],
      [90, 180],
    ]);
    const [before, after] = [targetOf(plan[1]), targetOf(moved[1])];
    expect(before && after && angleBetween(before, after)).toBeLessThan(1e-9);
    // 从后一段的起点拖动，效果相同
    expect(moveEdge(plan, 1, 0, at(90), LIMITS, site)).toEqual(moved);
    expect(spansOf(moveEdge(plan, 0, 1, at(500), LIMITS, site))[1]).toEqual([175, 180]);
    expect(spansOf(moveEdge(plan, 0, 1, at(-500), LIMITS, site))[0]).toEqual([0, 5]);
  });

  test('不相接时，最多移到邻段或整夜的界限', () => {
    expect(spansOf(moveEdge(plan, 3, 0, at(0), LIMITS, site))[3]).toEqual([200, 300]);
    expect(spansOf(moveEdge(plan, 2, 1, at(400), LIMITS, site))[2]).toEqual([180, 230]);
    expect(spansOf(moveEdge(plan, 3, 1, at(900), LIMITS, site))[3]).toEqual([230, 600]);
    expect(spansOf(moveEdge(plan, 0, 0, at(-900), LIMITS, site))[0]).toEqual([-60, 60]);
  });

  test('固定机位的构图不随时段改变', () => {
    const [ground] = moveEdge([framing(0, 60, 0, 'ground')], 0, 1, at(300), LIMITS, site);
    expect(ground).toMatchObject({ aim: framing(0, 60).aim });
  });

  test('换序后各自的时长、颜色与空隙不变', () => {
    const swapped = swapWithNext(plan, 2, site);
    expect(spansOf(swapped).slice(2)).toEqual([
      [180, 250],
      [280, 300],
    ]);
    expect(swapped[2]).toMatchObject({ purpose: 'meteors', tint: 2 });
    expect(spansOf(swapWithNext(swapped, 2, site))).toEqual(spansOf(plan));
    expect(swapWithNext(plan, 3, site)).toBe(plan);
  });

  test('删去一段，时间并入相接的等流星的一段', () => {
    expect(spansOf(removeSegment(plan, 0, site))[0]).toEqual([0, 180]);
    expect(spansOf(removeSegment(plan, 2, site))).toEqual([
      [0, 60],
      [60, 200],
      [230, 300],
    ]);
    expect(spansOf(removeSegment(plan, 3, site))).toEqual(spansOf(plan.slice(0, 3)));
    expect(removeSegment(plan.slice(0, 1), 0, site)).toHaveLength(1);
  });

  test('拆分出的一段换用新的颜色；底图、太短或画幅太多时不拆', () => {
    const split = splitSegment(plan, 1, at(100), site);
    expect(spansOf(split).slice(1, 3)).toEqual([
      [60, 100],
      [100, 180],
    ]);
    expect(split[2]).toMatchObject({ tint: 3 });
    expect(splitSegment(plan, 1, at(62), site)).toBe(plan);
    expect(splitSegment(plan, 2, at(190), site)).toBe(plan);
    const full = Array.from({ length: 8 }, (_, i) => framing(i * 60, i * 60 + 60, i));
    expect(splitSegment(full, 0, at(30), site)).toBe(full);
  });

  test.each([
    [-30, 0],
    [60, 1],
    [210, 3],
    [999, 3],
  ])('第 %d 分钟时，正在进行或即将开始的是第 %d 段', (minutes, expected) => {
    expect(segmentAt(plan, at(minutes))).toBe(expected);
  });
});
