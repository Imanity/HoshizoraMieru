import { BODIES } from 'keshiki-engine/core/astro/sky-object';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { expect, it } from 'vitest';
import { skyMarks } from './sky-marks.ts';

const site = { latitude: 31 * RAD, longitude: 102.85 * RAD, elevationM: 0 };
const marksFrom = (noon: string) => skyMarks(Date.parse(noon), site, []);

it('标出当夜的月食，食甚在其中', () => {
  const [mark, ...others] = marksFrom('2025-09-07T04:00:00Z');
  expect(others).toEqual([]);
  expect(mark).toMatchObject({ kind: 'eclipse', name: '月全食', detail: '食分 1.37' });
  expect(mark.object).toBe(BODIES.Moon);
  expect(new Date(mark.peakMs).toISOString().slice(0, 16)).toBe('2025-09-07T18:11');
  expect(mark.span[0]).toBeLessThan(mark.peakMs);
  expect(mark.span[1]).toBeGreaterThan(mark.peakMs);
});

it('半影月食另作说明，没有食的日子不标', () => {
  expect(marksFrom('2027-07-18T04:00:00Z')).toMatchObject([
    { name: '半影月食', detail: '月面只略微变暗' },
  ]);
  expect(marksFrom('2025-09-08T04:00:00Z')).toEqual([]);
});
