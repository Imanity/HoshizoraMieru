import { expect, test } from 'vitest';
import { framesIn, suppliesFor } from './supplies.ts';

test('一小时 20 秒曝光约 171 张', () => {
  expect(framesIn([0, 3_600_000], 20)).toBe(171);
});

test('存储与手册中 14 位无损压缩的大小相符，电池向上取整', () => {
  expect(suppliesFor(1000, 24.3, 1).gigabytes).toBeCloseTo(26.4, 0);
  expect(suppliesFor(1000, 45.4, 1).gigabytes / 47.3).toBeCloseTo(1, 0);
  expect(suppliesFor(1, 24, 1.5).batteries).toBe(1);
  expect(suppliesFor(1, 24, 7).batteries).toBe(5);
});
