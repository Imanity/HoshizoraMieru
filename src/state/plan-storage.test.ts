import { expect, it } from 'vitest';
import { parseCameras } from './plan-storage.ts';

const camera = {
  sensor: { widthMm: 36, heightMm: 24, megapixels: 24 },
  focalLengthMm: 24,
  portrait: true,
};

it('还原当前相机与常用组合', () => {
  const stored = { current: camera, saved: [camera, { ...camera, aspect: '16:9' }] };
  expect(parseCameras(JSON.stringify(stored))).toEqual(stored);
});

it('忽略缺失或无效的部分', () => {
  const broken = [
    null,
    1,
    { ...camera, focalLengthMm: 'x' },
    { ...camera, sensor: {} },
    { ...camera, aspect: '7:3' },
    camera,
  ];
  expect(parseCameras(JSON.stringify({ current: broken[2], saved: broken }))).toEqual({
    saved: [camera],
  });
  expect(parseCameras('null')).toEqual({ saved: [] });
});
