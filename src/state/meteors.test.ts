import { expect, test } from 'vitest';
import { bodyAltitude, isDark } from '../core/astro/night.ts';
import { RAD } from '../core/math/vec3.ts';
import { SHOWERS } from '../core/meteors/showers.ts';
import { flyToShower } from './meteors.ts';
import { siteOf, useScene } from './scene.ts';

const perseids = SHOWERS.find(({ id }) => id === 'PER') as (typeof SHOWERS)[number];

function jumpFrom(latitudeDeg: number, longitudeDeg: number, skyQuality: number) {
  useScene.setState({
    place: { name: '', latitude: latitudeDeg * RAD, longitude: longitudeDeg * RAD },
    timeMs: Date.UTC(2027, 7, 1),
    skyQuality,
  });
  flyToShower(perseids);
  const state = useScene.getState();
  return { timeMs: state.timeMs, site: siteOf(state) };
}

test.each([17, 18.5, 22])('天顶 %f 等时，跳到全黑的时刻', (skyQuality) => {
  const { timeMs, site } = jumpFrom(39.9, 116.4, skyQuality);
  expect(isDark(timeMs, site)).toBe(true);
});

test('整夜不全黑的地方，仍跳到天色较暗的时刻', () => {
  const { timeMs, site } = jumpFrom(62, 25, 21);
  expect(isDark(timeMs, site)).toBe(false);
  expect(bodyAltitude('Sun', timeMs, site)).toBeLessThan(-8 * RAD);
});
