import { fromHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { bodyAltitude } from 'keshiki-engine/core/astro/night';
import { angleBetween, RAD } from 'keshiki-engine/core/math/vec3';
import { fullFrame, nightOf, siteAt } from 'keshiki-engine/core/meteors/night.fixture';
import { peakTime, SHOWERS } from 'keshiki-engine/core/meteors/showers';
import { simulateNight } from 'keshiki-engine/core/meteors/simulate';
import { type CameraSetup, fieldOfView } from 'keshiki-engine/core/optics/camera';
import { describe, expect, test } from 'vitest';
import type { ArchOptions } from './arch.ts';
import { expectedCount, type Gear, meteorsCaught } from './composition.ts';
import { meteorNight, radiantPosition } from './meteor-night.ts';
import { planMeteors, type Scheme } from './meteor-plan.ts';
import { LOWEST_TILE, panoramaAt } from './panorama-schedule.ts';
import { aimAt, carry, GRAIN_MS, MOST_FRAMINGS, middleOf, type Segment } from './segments.ts';

const HOUR = 3_600_000;
const SCHEMES: Scheme[] = ['fixed', 'tracked', 'panorama', 'fisheye'];
const ARCH: ArchOptions = { overlap: 0.3, skyMargin: 12 * RAD, groundMargin: 10 * RAD, grid: null };
const settings = { iso: 6400, aperture: 2.8, shutterS: 20 };

/** 极大那一夜；经度换算成当地正午 */
function peakNight(showerId: string, latitudeDeg: number, longitudeDeg: number) {
  const shower = SHOWERS.find(({ id }) => id === showerId) as (typeof SHOWERS)[number];
  const offset = (longitudeDeg / 15) * HOUR;
  const peak = peakTime(shower, Date.UTC(2027, 0, 1));
  const noonMs =
    Math.floor((peak + offset - 12 * HOUR) / (24 * HOUR)) * 24 * HOUR + 12 * HOUR - offset;
  const site = siteAt(latitudeDeg, longitudeDeg, 500);
  const samples = nightOf(noonMs, 24, site);
  return { samples, noonMs, site, night: meteorNight(samples, noonMs, site, null) };
}

const gearFor = (scheme: Scheme, camera: CameraSetup): Gear => ({
  camera: scheme === 'fisheye' ? { ...fullFrame(8), fisheye: true } : camera,
  settings,
});
const waiting = (segments: Segment[]) =>
  segments.flatMap((segment) => (segment.purpose === 'meteors' ? [segment] : []));

describe.each([
  ['北纬 31°', 31, 103],
  ['北纬 62°', 62, 25],
  ['南纬 30°', -30, 20],
])('%s', (_, latitude, longitude) => {
  test.each(SHOWERS.map(({ id }) => id))('%s 的四种方案都可执行', (id) => {
    const { night } = peakNight(id, latitude, longitude);
    if (!night) return;
    const { dark, active, noonMs } = night;
    for (const camera of [fullFrame(24), fullFrame(50, true)])
      for (const scheme of SCHEMES) {
        const plan = planMeteors(scheme, night, gearFor(scheme, camera), ARCH);
        const framings = waiting(plan);
        expect(framings.length).toBeGreaterThan(0);
        expect(framings.length).toBeLessThanOrEqual(MOST_FRAMINGS);
        // 颜色各不相同
        expect(new Set(framings.map(({ tint }) => tint)).size).toBe(framings.length);
        plan.forEach(({ span: [from, to] }, i) => {
          expect(to).toBeGreaterThan(from);
          expect([from % GRAIN_MS, to % GRAIN_MS]).toEqual([0, 0]);
          expect(from).toBeGreaterThanOrEqual(i > 0 ? plan[i - 1].span[1] : noonMs);
        });
        for (const { span } of framings) {
          expect(span[0]).toBeGreaterThanOrEqual(active[0]);
          expect(span[1]).toBeLessThanOrEqual(active[1]);
        }
        for (const { span } of plan.filter(({ purpose }) => purpose === 'panorama')) {
          expect(span[0]).toBeGreaterThanOrEqual(dark[0]);
          expect(span[1]).toBeLessThanOrEqual(dark[1]);
        }
      }
  });
});

describe('2027 年英仙座流星雨，北纬 31°', () => {
  const { night, samples } = peakNight('PER', 31, 103);
  if (!night) throw new Error('这一夜应当可以拍摄');
  const plan = (scheme: Scheme, camera = fullFrame(24)) =>
    planMeteors(scheme, night, gearFor(scheme, camera), ARCH);
  const countOf = (segments: Segment[], gear: Gear) =>
    waiting(segments).reduce((sum, framing) => sum + expectedCount(framing, night, gear), 0);

  test('固定机位优于随意选的方位，并留有地景', () => {
    const [best] = waiting(plan('fixed'));
    const gear = gearFor('fixed', fullFrame(24));
    for (const turn of [90, 180, 270]) {
      const other = { ...best, aim: { ...best.aim, azimuth: best.aim.azimuth + turn * RAD } };
      expect(expectedCount(best, night, gear)).toBeGreaterThan(expectedCount(other, night, gear));
    }
    // 画面下缘在地平线以下
    expect(best.aim.altitude).toBeLessThan(fieldOfView(gear.camera)[1] / 2);
  });

  test('跟踪方案始终对准辐射点，前景拍于蓝调时刻', () => {
    const [foreground, tracked] = plan('tracked');
    if (tracked.purpose !== 'meteors') throw new Error('第二段应当是跟踪');
    for (const timeMs of [tracked.span[0], middleOf(tracked.span), tracked.span[1]]) {
      const { azimuth, altitude } = aimAt(tracked, timeMs, night.site);
      const radiant = radiantPosition(night.shower, timeMs, night.site);
      const gap = angleBetween(fromHorizontal(azimuth, altitude), fromHorizontal(...radiant));
      expect(gap).toBeLessThan(0.5 * RAD);
    }
    expect(foreground.purpose).toBe('foreground');
    const sun = bodyAltitude('Sun', middleOf(foreground.span), night.site) / RAD;
    expect(sun).toBeGreaterThan(-8);
    expect(sun).toBeLessThan(-4);
  });

  test('拼接方案的每一幅对齐星空后都落在底图的一格上，且轮到时足够高', () => {
    const segments = plan('panorama');
    const base = segments.find(({ purpose }) => purpose === 'panorama');
    if (!base) throw new Error('应当有底图');
    const baseMs = middleOf(base.span);
    const { tiles } = panoramaAt(baseMs, night.site, null, fullFrame(24), ARCH);
    for (const { aim, span, guide } of waiting(segments)) {
      expect(span[1] - span[0]).toBeGreaterThanOrEqual(HOUR / 2 - GRAIN_MS);
      if (guide !== 'stars') continue;
      expect(aim.altitude).toBeGreaterThanOrEqual(LOWEST_TILE);
      const back = carry(aim, middleOf(span), baseMs, night.site);
      const gaps = tiles.map((tile) =>
        angleBetween(
          fromHorizontal(back.azimuth, back.altitude),
          fromHorizontal(tile.azimuth, tile.altitude),
        ),
      );
      expect(Math.min(...gaps)).toBeLessThan(1e-6);
    }
  });

  test('鱼眼覆盖最广，预计数量最多', () => {
    const [wide, fixed] = (['fisheye', 'fixed'] as const).map((scheme) =>
      countOf(plan(scheme), gearFor(scheme, fullFrame(24))),
    );
    expect(wide).toBeGreaterThan(fixed);
  });

  test.each(SCHEMES)('方案 %s：多次模拟拍到的平均数与解析期望一致', (scheme) => {
    const gear = gearFor(scheme, fullFrame(24));
    const segments = plan(scheme);
    const runs = 60;
    let caught = 0;
    for (let seed = 0; seed < runs; seed++) {
      const meteors = simulateNight(samples, null, gear.camera, settings, seed);
      const catches = meteorsCaught(meteors, segments, gear.camera, night.site);
      caught += catches.length;
      for (const { meteor, framing } of catches) {
        expect(meteor.timeMs).toBeGreaterThanOrEqual(framing.span[0]);
        expect(meteor.timeMs).toBeLessThan(framing.span[1]);
      }
    }
    const expected = countOf(segments, gear) * runs;
    // 三倍标准差，另加格点近似的 5%
    expect(Math.abs(caught - expected)).toBeLessThan(3 * Math.sqrt(expected) + 0.05 * expected);
  });
});

test('辐射点整夜不升起时没有计划', () => {
  expect(peakNight('URS', -35, 20).night).toBeNull();
});
