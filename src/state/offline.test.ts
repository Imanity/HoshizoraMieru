import { RAD } from 'keshiki-engine/core/math/vec3';
import { expect, it } from 'vitest';
import { chooseSavedPlace, parsePlaces, savedAs } from './offline.ts';
import { useScene } from './store.ts';

const ridge = { name: '山脊', latitude: 31 * RAD, longitude: 103 * RAD, savedAtMs: 1 };

it('只恢复可识别的机位，损坏的内容忽略', () => {
  const broken = [
    null,
    3,
    {},
    { ...ridge, latitude: 9 },
    { ...ridge, savedAtMs: '昨天' },
    { ...ridge, eyeHeightM: 300 },
  ];
  const tower = { ...ridge, eyeHeightM: 150 };
  expect(parsePlaces(JSON.stringify([ridge, tower, ...broken]))).toEqual([ridge, tower]);
  for (const text of [null, '', '{', '{"a":1}']) expect(parsePlaces(text)).toEqual([]);
});

it('网址中的坐标略有舍入，仍认得出是同一机位', () => {
  const rounded = { name: '', latitude: 31.000004 * RAD, longitude: 103 * RAD };
  expect(savedAs([ridge], rounded)).toBe(ridge);
  expect(savedAs([ridge], { ...rounded, latitude: 31.001 * RAD })).toBeNull();
});

it('换到保存的机位时恢复当时的高度，早先保存的按站立计', () => {
  chooseSavedPlace({ ...ridge, eyeHeightM: 150 });
  expect(useScene.getState().outlook).toEqual({ eyeHeightM: 150, refraction: true });
  chooseSavedPlace(ridge);
  expect(useScene.getState().outlook.eyeHeightM).toBe(2);
});
