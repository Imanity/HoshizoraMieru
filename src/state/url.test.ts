import { RAD } from 'keshiki-engine/core/math/vec3';
import { STANDING } from 'keshiki-engine/core/terrain/skyline';
import { describe, expect, it } from 'vitest';
import { useScene } from './store.ts';
import { formatHash, parseHash, resumeFrom } from './url.ts';

const scene = {
  ...useScene.getState(),
  place: { name: '理塘 · 川西', latitude: 29.99 * RAD, longitude: 100.27 * RAD },
  timeMs: Date.parse('2027-08-12T18:30:00Z'),
  rate: 0,
  pointing: { azimuth: 185.5 * RAD, altitude: -3.25 * RAD, fov: 84 * RAD },
};

describe('网址中的场景', () => {
  it('写入后可还原', () => {
    const restored = parseHash(formatHash(scene));
    expect(restored.timeMs).toBe(scene.timeMs);
    expect(restored.place?.name).toBe(scene.place.name);
    expect(restored.place?.latitude).toBeCloseTo(scene.place.latitude, 7);
    expect(restored.pointing?.altitude).toBeCloseTo(scene.pointing.altitude, 5);
  });

  it('时间精确到秒，整分钟时不写秒数', () => {
    expect(formatHash(scene)).toContain('t=2027-08-12T18%3A30Z');
    const timeMs = scene.timeMs + 50_000;
    expect(parseHash(formatHash({ ...scene, timeMs })).timeMs).toBe(timeMs);
  });

  it('实时模式不固定时间', () => {
    expect(parseHash(formatHash({ ...scene, rate: 1 })).timeMs).toBeUndefined();
    const framed = formatHash({ ...scene, rate: 1, framing: true });
    expect(parseHash(framed).timeMs).toBe(scene.timeMs);
  });

  it('高度与光路只在改动过时写入，越界时按默认', () => {
    const outlookOf = (hash: string) => parseHash(hash).outlook;
    expect(formatHash(scene)).not.toMatch(/&(h|refraction)=/);
    expect(outlookOf(formatHash(scene))).toEqual(STANDING);
    for (const outlook of [
      { eyeHeightM: 0.1, refraction: true },
      { eyeHeightM: 200, refraction: false },
    ])
      expect(outlookOf(formatHash({ ...scene, outlook }))).toEqual(outlook);
    for (const height of ['0', '201', '-3', 'x', ''])
      expect(outlookOf(`#lat=31&lon=103&h=${height}`)).toEqual(STANDING);
  });

  it('忽略缺失或越界的字段', () => {
    expect(parseHash('')).toEqual({});
    expect(parseHash('#lat=95&lon=10&t=abc&az=10&alt=20')).toEqual({});
  });
});

describe('从上次离开的地方继续', () => {
  const now = Date.UTC(2027, 7, 13, 6);
  const resume = (session: string) =>
    Object.fromEntries(new URLSearchParams(resumeFrom(session, now).slice(1)));

  it('只看天空时保留机位，不停在过去的时间', () => {
    expect(resume('#lat=31&lon=103&t=2027-08-13T05:00Z')).toEqual({ lat: '31', lon: '103' });
  });

  it('默认机位搬走以后，不再回到林中的旧址；自己选的机位不受影响', () => {
    const view = 'az=180.0000&alt=14.0000&fov=100.000';
    const former = '四姑娘山 · 猫鼻梁';
    expect(resume(`#lat=30.98790&lon=102.85120&name=${former}&${view}&plan=arch`)).toEqual({
      plan: 'arch',
    });
    const chosen = resume(`#lat=30.98790&lon=102.85130&name=${former}&${view}`);
    expect(chosen).toMatchObject({ lat: '30.98790', lon: '102.85130', az: '180.0000' });
  });

  it('尚未结束的计划连同时间一起保留', () => {
    const plan = '#lat=31&t=2027-08-12T20:00Z&plan=meteors&seg=p_2030_2105';
    expect(resume(plan)).toEqual(Object.fromEntries(new URLSearchParams(plan.slice(1))));
  });

  it('过期的计划只保留构图，不套用到另一夜', () => {
    expect(resume('#t=2027-08-01T20:00Z&plan=meteors&f=24&seg=p_2030_2105')).toEqual({
      plan: 'meteors',
      f: '24',
    });
  });
});
