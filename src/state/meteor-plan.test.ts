import { RAD } from 'keshiki-engine/core/math/vec3';
import { beforeEach, describe, expect, test } from 'vitest';
import { middleOf } from '../core/planner/segments.ts';
import {
  caughtFrom,
  currentSegment,
  deleteSegment,
  isEdited,
  meteorShots,
  moveSegmentEdge,
  planEstimate,
  planningWindow,
  restorePlan,
  segmentsOf,
  splitNow,
  swapSegments,
} from './meteor-plan.ts';
import { cameraCountOf, meteorStackOf } from './meteors.ts';
import { aimOf, changeAim, changePlan, planMeteorNight, selectSegment, shotsOf } from './plan.ts';
import { useScene } from './store.ts';

const HOUR = 3_600_000;
const initial = useScene.getState();
const get = () => useScene.getState();
const spans = () => segmentsOf(get()).map(({ span }) => span);

/** 2027 年英仙座流星雨极大夜，川西 */
beforeEach(() => {
  useScene.setState(initial, true);
  useScene.setState({
    place: { name: '', latitude: 31 * RAD, longitude: 103 * RAD },
    timeMs: Date.UTC(2027, 7, 13, 6),
    framing: true,
  });
});

describe('自动方案', () => {
  test('选好流星雨与器材后，不做调整即可执行；时间跳到等流星的时段', () => {
    planMeteorNight();
    const current = currentSegment(get());
    if (!current) throw new Error('应当有计划');
    expect(current.purpose).toBe('meteors');
    expect(get().timeMs).toBe(middleOf(current.span));
    expect(get().layers.meteors).toBe(true);
    const estimate = planEstimate(get());
    expect(estimate?.total[1]).toBeGreaterThan(20);
    expect(cameraCountOf(get())).toEqual(estimate?.total);
  });

  test('换机位、日期或器材时重新生成；没有流星雨的夜晚退回单张', () => {
    planMeteorNight();
    const before = segmentsOf(get());
    changePlan({ camera: { ...get().plan.camera, focalLengthMm: 14 } });
    expect(segmentsOf(get())).not.toBe(before);
    useScene.setState({ timeMs: Date.UTC(2027, 2, 10, 16) });
    expect(segmentsOf(get())).toEqual([]);
    expect(planningWindow(get())).toBeNull();
    expect(shotsOf(get()).aims).toEqual([get().plan.aim]);
  });

  test('可安排的时间从日落到日出，包含所有时段', () => {
    changePlan({ scheme: 'tracked' });
    planMeteorNight();
    const window = planningWindow(get());
    if (!window) throw new Error('应当有计划');
    for (const [from, to] of spans()) {
      expect(from).toBeGreaterThan(window[0]);
      expect(to).toBeLessThan(window[1]);
    }
  });
});

describe('用户的改动', () => {
  test('改动后不再随器材更新，恢复后重新自动生成', () => {
    planMeteorNight();
    const automatic = segmentsOf(get());
    const [[from, to]] = spans();
    moveSegmentEdge(0, 1, to - HOUR);
    expect(isEdited(get())).toBe(true);
    changePlan({ camera: { ...get().plan.camera, focalLengthMm: 14 } });
    expect(spans()).toEqual([[from, to - HOUR]]);
    changePlan({ camera: initial.plan.camera });
    restorePlan();
    expect(segmentsOf(get())).toEqual(automatic);
  });

  test('没有实际变化时不算改动', () => {
    planMeteorNight();
    const [[, to]] = spans();
    moveSegmentEdge(0, 1, to + 60_000);
    useScene.setState({ timeMs: to });
    splitNow(0);
    expect(isEdited(get())).toBe(false);
  });

  test('换到另一夜、另一处或另一方案时，改动不适用；换回来仍在', () => {
    planMeteorNight();
    const [[, to]] = spans();
    moveSegmentEdge(0, 1, to - HOUR);
    const { timeMs, place } = get();
    changePlan({ scheme: 'fisheye' });
    expect(isEdited(get())).toBe(false);
    changePlan({ scheme: 'fixed' });
    useScene.setState({ timeMs: timeMs + 24 * HOUR });
    expect(isEdited(get())).toBe(false);
    useScene.setState({ timeMs, place: { ...place, latitude: 40 * RAD } });
    expect(isEdited(get())).toBe(false);
    useScene.setState({ place });
    expect(spans()[0][1]).toBe(to - HOUR);
  });

  test('在天空中转动画框，只改变此刻的一段', () => {
    changePlan({ scheme: 'panorama' });
    planMeteorNight();
    const before = segmentsOf(get());
    const single = get().plan.aim;
    changeAim({ azimuth: 200 * RAD });
    expect(aimOf(get()).azimuth).toBeCloseTo(200 * RAD, 9);
    expect(get().plan.aim).toBe(single);
    const changed = segmentsOf(get()).filter((segment, i) => segment !== before[i]);
    expect(changed).toEqual([currentSegment(get())]);
  });

  test('换序、删除与拆分后，编号与颜色仍一一对应', () => {
    changePlan({ scheme: 'panorama' });
    planMeteorNight();
    const count = segmentsOf(get()).length;
    swapSegments(0);
    selectSegment(0);
    splitNow(0);
    expect(segmentsOf(get())).toHaveLength(count + 1);
    deleteSegment(1);
    expect(segmentsOf(get())).toHaveLength(count);
    const { colors, labels, aims, selected } = meteorShots(get()) ?? { colors: [] };
    expect(new Set(colors).size).toBe(colors.length);
    expect(labels).toEqual(aims?.map((_, i) => String(i + 1)));
    expect(selected).toBe(0);
  });
});

test('拍底图时，画框为其中各张，随时间逐张推进', () => {
  changePlan({ scheme: 'panorama' });
  planMeteorNight();
  const base = segmentsOf(get()).find(({ purpose }) => purpose === 'panorama');
  if (!base) throw new Error('应当有底图');
  const [from, to] = base.span;
  const at = (share: number) => {
    useScene.setState({ timeMs: from + share * (to - from) });
    return shotsOf(get());
  };
  expect(at(0).selected).toBe(0);
  expect(at(0.999).selected).toBe(at(0).aims.length - 1);
  expect(at(0).aims.length).toBeGreaterThan(2);
});

test('堆栈只留下按计划拍到的流星；收起画框后恢复全部', () => {
  planMeteorNight();
  const planned = meteorStackOf(get());
  expect(planned.traced?.length).toBe(planned.meteors.length);
  expect(caughtFrom(get(), planned.meteors)?.meteors).toEqual(planned.meteors);
  useScene.setState({ framing: false });
  const all = meteorStackOf(get());
  expect(all.traced).toBeNull();
  expect(all.meteors.length).toBeGreaterThan(planned.meteors.length);
});
