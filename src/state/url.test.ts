import { describe, expect, it } from 'vitest';
import { RAD } from '../core/math/vec3.ts';
import { useScene } from './scene.ts';
import { formatHash, parseHash } from './url.ts';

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

  it('实时模式不固定时间', () => {
    expect(parseHash(formatHash({ ...scene, rate: 1 })).timeMs).toBeUndefined();
    const framed = formatHash({ ...scene, rate: 1, framing: true });
    expect(parseHash(framed).timeMs).toBe(scene.timeMs);
  });

  it('忽略缺失或越界的字段', () => {
    expect(parseHash('')).toEqual({});
    expect(parseHash('#lat=95&lon=10&t=abc&az=10&alt=20')).toEqual({});
  });
});
