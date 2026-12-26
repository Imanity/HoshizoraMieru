import { RAD } from 'keshiki-engine/core/math/vec3';
import type { Skyline } from 'keshiki-engine/core/terrain/skyline';
import { describe, expect, it } from 'vitest';
import { findArchNight, nextArchNight } from './arch-night.ts';

/** 四面等高的山脊 */
const ridge = (altitude: number): Skyline => ({
  azimuthCount: 360,
  foot: new Float32Array(360),
  top: new Float32Array(360).fill(altitude),
  relief: new Uint16Array(),
  bounds: new Uint8Array(),
  treetops: null,
});
const litang = { latitude: 29.99 * RAD, longitude: 100.27 * RAD, elevationM: 4000 };
const longyearbyen = { latitude: 78.22 * RAD, longitude: 15.65 * RAD, elevationM: 10 };
const noon = (date: string) => Date.parse(`${date}T12:00:00+08:00`);
const clock = (timeMs: number) => new Date(timeMs + 8 * 3_600_000).toISOString().slice(5, 16);

describe('推荐拍摄时段', () => {
  it('四月新月夜：后半夜银心升起后直到晨光始，越早拱顶越低', () => {
    const { spans, moonless, best } = findArchNight(noon('2027-04-06'), litang, null);
    expect(spans).toHaveLength(1);
    expect(moonless).toHaveLength(1);
    expect(moonless[0].map(clock)).toEqual(spans[0].map(clock));
    expect(best).toBe(moonless[0][0]);
  });

  it('山脊越高，时段开始得越晚', () => {
    const open = findArchNight(noon('2027-04-06'), litang, null);
    const enclosed = findArchNight(noon('2027-04-06'), litang, ridge(12 * RAD));
    expect(enclosed.spans[0][0]).toBeGreaterThan(open.spans[0][0] + 30 * 60_000);
    expect(enclosed.spans[0][1]).toBeCloseTo(open.spans[0][1], -4);
  });

  it('满月前后没有无月时段时，仍给出有月光的最佳时刻', () => {
    const { spans, moonless, best } = findArchNight(noon('2027-05-20'), litang, null);
    expect(spans.length).toBeGreaterThan(0);
    expect(moonless).toEqual([]);
    expect(best).not.toBeNull();
  });

  it('十二月银心与太阳同升落，下一次要等到来年', () => {
    expect(findArchNight(noon('2026-12-23'), litang, null).best).toBeNull();
    const next = nextArchNight(noon('2026-12-23'), litang, null);
    expect(next?.moonless.length).toBeGreaterThan(0);
    expect(next?.best).toBeGreaterThan(noon('2027-01-10'));
    expect(next?.best).toBeLessThan(noon('2027-03-15'));
  });

  it('高纬度与四面高山之中看不到银心', () => {
    expect(nextArchNight(noon('2026-12-23'), longyearbyen, null)).toBeNull();
    expect(nextArchNight(noon('2026-12-23'), litang, ridge(50 * RAD))).toBeNull();
  });
});
