import { RAD } from 'keshiki-engine/core/math/vec3';
import { expect, it } from 'vitest';
import {
  formatAzimuth,
  formatCoordinates,
  formatDates,
  formatDuration,
  formatElevation,
  formatPrecipitation,
  formatRange,
  formatVisibility,
  nearestMinute,
  parseCoordinates,
} from './format.ts';

it('方位附带八方位名称', () => {
  expect(formatAzimuth(180 * RAD)).toBe('南 180.0°');
  expect(formatAzimuth(359.9 * RAD)).toBe('北 359.9°');
});

it.each([
  [2.42, 0, '雨 2.4 mm/h'],
  [0, 0.7, '雪 0.7 cm/h'],
  [0.5, 0.2, '雨 0.5 mm/h，雪 0.2 cm/h'],
  [0.04, 0, '无'],
  [null, null, null],
])('雨 %s 与雪 %s 写作 %s', (rain, snow, expected) => {
  expect(formatPrecipitation(rain, snow)).toBe(expected);
});

it('浓雾中的能见度写到 10 m', () => {
  expect(formatVisibility(234)).toBe('230 m');
  expect(formatVisibility(1600)).toBe('2 km');
});

it('时刻四舍五入到分钟，临近午夜时进到次日', () => {
  const at = (time: string) => nearestMinute(Date.parse(`2026-11-04T${time}Z`), 'Asia/Shanghai');
  expect(at('08:26:29')).toEqual({ date: '2026-11-04', time: '16:26' });
  expect(at('08:26:30')).toEqual({ date: '2026-11-04', time: '16:27' });
  expect(at('15:59:50')).toEqual({ date: '2026-11-05', time: '00:00' });
});

it.each([
  [45, '45 秒'],
  [120, '2 分'],
  [145.4, '2 分 25 秒'],
  [3900, '1 小时 5 分'],
])('时长 %d 秒写作 %s', (seconds, expected) => {
  expect(formatDuration(seconds)).toBe(expected);
});

it('日期范围不重复写年份', () => {
  const [november, december] = [Date.UTC(2026, 10, 14), Date.UTC(2026, 11, 19)];
  expect(formatDates(november, december)).toBe('2026/11/14 至 12/19');
  expect(formatDates(december, december)).toBe('2026/12/19');
  expect(formatDates(december, Date.UTC(2027, 0, 3))).toBe('2026/12/19 至 2027/1/3');
});

it('推算的海拔取到 50 m', () => {
  expect(formatElevation(3904)).toBe('3,900 m');
  expect(formatElevation(982)).toBe('1,000 m');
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

it('粗略的范围保留两位有效数字', () => {
  expect(formatRange([408, 893])).toBe('410–890');
  expect(formatRange([0, 3])).toBe('0–3');
  expect(formatRange([0, 0])).toBe('0');
});
