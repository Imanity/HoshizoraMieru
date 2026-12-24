import { RAD } from 'keshiki-engine/core/math/vec3';
import { expect, it } from 'vitest';
import { parsePlaces, savedAs } from './offline.ts';

const ridge = { name: '山脊', latitude: 31 * RAD, longitude: 103 * RAD, savedAtMs: 1 };

it('只恢复可识别的机位，损坏的内容忽略', () => {
  const broken = [null, 3, {}, { ...ridge, latitude: 9 }, { ...ridge, savedAtMs: '昨天' }];
  expect(parsePlaces(JSON.stringify([ridge, ...broken]))).toEqual([ridge]);
  for (const text of [null, '', '{', '{"a":1}']) expect(parsePlaces(text)).toEqual([]);
});

it('网址中的坐标略有舍入，仍认得出是同一机位', () => {
  const rounded = { name: '', latitude: 31.000004 * RAD, longitude: 103 * RAD };
  expect(savedAs([ridge], rounded)).toBe(ridge);
  expect(savedAs([ridge], { ...rounded, latitude: 31.001 * RAD })).toBeNull();
});
