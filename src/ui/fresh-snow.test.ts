import { FRESH_SNOW } from 'keshiki-engine/core/weather/ground-history';
import { expect, it } from 'vitest';
import { freshSnowOnGround, highestGroundM } from './fresh-snow.ts';

/** 自 fromM 起有这么厚的雪 */
const snowFrom = (fromM: number, depthCm: number) =>
  Array.from({ length: FRESH_SNOW.rows }, (_, row) =>
    row * FRESH_SNOW.stepM >= fromM ? depthCm : 0,
  );

it('比四周最高的地面还高的新雪不算', () => {
  expect(freshSnowOnGround(snowFrom(4800, 50), 400)).toBeNull();
  expect(freshSnowOnGround(snowFrom(1950, 50), 3776)?.lineM).toBeCloseTo(1850, -2);
});

it('盖住一半地面的高度若在山顶之上，只算薄薄一层', () => {
  const depthsCm = snowFrom(0, 0.01).map((depth, row) =>
    row * FRESH_SNOW.stepM >= 3000 ? 50 : depth,
  );
  expect(freshSnowOnGround(depthsCm, 1000)).toEqual({ lineM: null });
});

it('低地也有厚雪时，自海平面起', () => {
  expect(freshSnowOnGround(snowFrom(0, 50), 20)).toEqual({ lineM: 0 });
  expect(freshSnowOnGround(snowFrom(0, 50), -400), '低于海平面的地方').toEqual({ lineM: 0 });
});

it('最高的地面取自各级地形', () => {
  const levels = [
    { groundElevationM: 981, highestM: 400 },
    { groundElevationM: 981, highestM: 2795 },
  ];
  expect(highestGroundM({ levels } as Parameters<typeof highestGroundM>[0])).toBe(3776);
});
