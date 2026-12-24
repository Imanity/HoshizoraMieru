import { RAD } from 'keshiki-engine/core/math/vec3';
import { beforeEach, describe, expect, it } from 'vitest';
import { SHORTEST_MS } from '../core/planner/segments.ts';
import { isEdited, moveSegmentEdge, segmentsOf, swapSegments } from './meteor-plan.ts';
import { applyPlan } from './plan-url.ts';
import { type AppState, useScene } from './store.ts';
import { formatHash } from './url.ts';

const initial = useScene.getState();
/** 英仙座极大前后，猫鼻梁 */
const night: Partial<AppState> = {
  timeMs: Date.UTC(2027, 7, 12, 17),
  framing: true,
  cameraSettings: { iso: 3200, aperture: 1.8, shutterS: 1 / 8000 },
};
const parametersOf = (state: AppState) => new URLSearchParams(formatHash(state).slice(1));

/** 写入网址，再在另一处打开 */
function reopen() {
  const parameters = parametersOf(useScene.getState());
  const { timeMs, place } = useScene.getState();
  useScene.setState({ ...initial, timeMs, place: { ...place } });
  applyPlan(parameters);
  return useScene.getState();
}

beforeEach(() => useScene.setState({ ...initial, ...night }));

describe('网址中的拍摄计划', () => {
  it('没有显示画框时不写入', () => {
    expect(parametersOf({ ...useScene.getState(), framing: false }).has('plan')).toBe(false);
  });

  it('单张：相机、指向与曝光可还原', () => {
    const sensor = { widthMm: 23.5, heightMm: 15.6, megapixels: 26.1 };
    const plan = {
      ...initial.plan,
      camera: { sensor, focalLengthMm: 16.5, aspect: '16:9' as const, portrait: true },
      aim: { azimuth: 200.5 * RAD, altitude: -3.25 * RAD, roll: -90 * RAD },
    };
    useScene.setState({ plan });
    const restored = reopen();
    expect(restored.framing).toBe(true);
    expect(restored.plan.camera).toEqual(plan.camera);
    expect(restored.plan.aim.azimuth).toBeCloseTo(plan.aim.azimuth, 6);
    expect(restored.plan.aim.altitude).toBeCloseTo(plan.aim.altitude, 6);
    expect(restored.plan.aim.roll).toBeCloseTo(plan.aim.roll, 6);
    expect(restored.cameraSettings).toEqual(night.cameraSettings);
  });

  it('没有写明宽高比的链接用整个画幅，不沿用当前的裁切', () => {
    const parameters = parametersOf(useScene.getState());
    const camera = { ...initial.plan.camera, aspect: '1:1' as const };
    useScene.setState({ plan: { ...initial.plan, camera } });
    applyPlan(parameters);
    expect(useScene.getState().plan.camera.aspect).toBeUndefined();
  });

  it('拱桥：重叠、余量与锁定的行列可还原', () => {
    const arch = {
      overlap: 0.35,
      skyMargin: 15 * RAD,
      groundMargin: 5 * RAD,
      grid: { cols: 7, rows: 2 },
    };
    useScene.setState({ plan: { ...initial.plan, mode: 'arch', arch } });
    const { plan } = reopen();
    expect(plan.mode).toBe('arch');
    expect(plan.arch.overlap).toBeCloseTo(0.35, 9);
    expect(plan.arch.skyMargin).toBeCloseTo(arch.skyMargin, 9);
    expect(plan.arch.grid).toEqual(arch.grid);
  });

  it('流星雨：自动方案重新生成，结果相同', () => {
    useScene.setState({ plan: { ...initial.plan, mode: 'meteors', scheme: 'tracked' } });
    const before = segmentsOf(useScene.getState());
    expect(parametersOf(useScene.getState()).has('seg')).toBe(false);
    const restored = reopen();
    expect(restored.layers.meteors).toBe(true);
    expect(isEdited(restored)).toBe(false);
    expect(segmentsOf(restored)).toEqual(before);
  });

  it('流星雨：改动过的各段可还原', () => {
    useScene.setState({ plan: { ...initial.plan, mode: 'meteors', scheme: 'panorama' } });
    const [first] = segmentsOf(useScene.getState());
    moveSegmentEdge(0, 1, first.span[1] - 2 * SHORTEST_MS);
    swapSegments(0);
    const before = segmentsOf(useScene.getState());
    const restored = reopen();
    const after = segmentsOf(restored);
    expect(isEdited(restored)).toBe(true);
    expect(after.map(({ span }) => span)).toEqual(before.map(({ span }) => span));
    after.forEach((segment, i) => {
      const original = before[i];
      expect(segment.purpose).toBe(original.purpose);
      if (segment.purpose === 'panorama' || original.purpose === 'panorama') return;
      expect(segment.guide).toBe(original.guide);
      expect(segment.tint).toBe(original.tint);
      expect(Math.abs(segment.aim.altitude - original.aim.altitude)).toBeLessThan(0.01 * RAD);
      expect(Math.abs(segment.aim.azimuth - original.aim.azimuth)).toBeLessThan(0.01 * RAD);
    });
  });

  it.each([
    ['时间颠倒', ['m_2000_1900_10_20_0_g_0']],
    ['互相重叠', ['m_1500_1700_10_20_0_g_0', 'm_1600_1800_10_20_0_g_1']],
    ['时刻无效', ['m_2561_1900_10_20_0_g_0']],
    ['指向越界', ['m_1500_1700_10_95_0_g_0']],
    ['缺少数值', ['m_1500_1700_10_20']],
    ['无法识别', ['x_1500_1700']],
    ['借用原型上的名称', ['m_1500_1700_10_20_0_constructor_0']],
    ['段数过多', Array.from({ length: 11 }, (_, i) => `p_1${i % 10}00_1${i % 10}30`)],
  ])('各段%s时整份作废，改用自动方案', (_, segments) => {
    const parameters = new URLSearchParams({ plan: 'meteors', scheme: 'fixed' });
    for (const segment of segments) parameters.append('seg', segment);
    applyPlan(parameters);
    const state = useScene.getState();
    expect(state.plan.edited).toBeNull();
    expect(segmentsOf(state).length).toBeGreaterThan(0);
  });

  it('越界或残缺的字段忽略，其余照常采用', () => {
    applyPlan(new URLSearchParams('plan=single&f=1e9&sensor=36_24&aim=10_20_0&exp=__'));
    const { plan, cameraSettings } = useScene.getState();
    expect(plan.camera.focalLengthMm).toBe(initial.plan.camera.focalLengthMm);
    expect(plan.camera.sensor).toEqual(initial.plan.camera.sensor);
    expect(plan.aim.altitude).toBeCloseTo(20 * RAD, 9);
    expect(cameraSettings).toEqual(night.cameraSettings);
  });

  it('没有计划时不改变场景', () => {
    const before = useScene.getState();
    applyPlan(new URLSearchParams('plan=unknown&f=50'));
    expect(useScene.getState()).toBe(before);
  });
});
