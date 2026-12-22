import { expect, it } from 'vitest';
import { RAD } from '../core/math/vec3.ts';
import { formatAzimuth, formatCoordinates, parseCoordinates } from './format.ts';

it('方位附带八方位名称', () => {
  expect(formatAzimuth(180 * RAD)).toBe('南 180.0°');
  expect(formatAzimuth(359.9 * RAD)).toBe('北 359.9°');
});

it('坐标带半球字母', () => {
  expect(formatCoordinates(-33.87 * RAD, 151.21 * RAD)).toBe('33.870°S 151.210°E');
});

it.each([
  ['30.988, 102.851', { latitudeDeg: 30.988, longitudeDeg: 102.851 }],
  ['-33.87，151.21', { latitudeDeg: -33.87, longitudeDeg: 151.21 }],
  ['102.851, 30.988', null],
  ['理塘', null],
])('解析坐标 %s', (text, expected) => {
  expect(parseCoordinates(text)).toEqual(expected);
});
