import { RAD } from 'keshiki-engine/core/math/vec3';
import { fullFrame, nightOf, siteAt } from 'keshiki-engine/core/meteors/night.fixture';
import { STANDING } from 'keshiki-engine/core/terrain/skyline';
import { expect, test } from 'vitest';
import { meteorNight } from '../core/planner/meteor-night.ts';
import { planMeteors, type Scheme } from '../core/planner/meteor-plan.ts';
import { panoramaAt } from '../core/planner/panorama-schedule.ts';
import { middleOf } from '../core/planner/segments.ts';
import { labelsOf } from '../state/meteor-plan.ts';
import { buildShotList, shotListText } from './shot-list.ts';

const NOON = Date.UTC(2027, 7, 13, 4);
const site = siteAt(31, 103, 3500 + STANDING.eyeHeightM);
const night = meteorNight(nightOf(NOON, 24, site), NOON, site, null);
const camera = fullFrame(24);
const settings = { iso: 6400, aperture: 2.8, shutterS: 20 };
const arch = { overlap: 0.3, skyMargin: 12 * RAD, groundMargin: 10 * RAD, grid: null };

function textFor(scheme: Scheme, eyeHeightM = STANDING.eyeHeightM) {
  if (!night) throw new Error('这一夜应当可以拍摄');
  const segments = planMeteors(scheme, night, { camera, settings }, arch);
  const base = segments.find(({ purpose }) => purpose === 'panorama');
  return shotListText(
    buildShotList({
      place: { name: '猫鼻梁', latitude: site.latitude, longitude: site.longitude },
      timeZone: 'Asia/Shanghai',
      night,
      eyeHeightM,
      scheme,
      camera,
      settings,
      segments,
      labels: labelsOf(segments),
      estimate: { each: segments.map(() => [4, 29]), total: [40, 130] },
      panorama: base ? panoramaAt(middleOf(base.span), site, null, camera, arch) : null,
    }),
  );
}

test('固定机位：写明日期、机位、器材、时段、指向与物资', () => {
  const text = textFor('fixed');
  expect(text).toContain('英仙座流星雨拍摄清单\n');
  expect(text).toContain('日期：2027-08-13 傍晚至次日清晨，当地时间 UTC+8');
  expect(text).toContain('机位：猫鼻梁，31.000°N 103.000°E，海拔 3500 米');
  expect(text).toContain('器材：全画幅 24mm 横，视场 74° × 53°');
  expect(text).toContain('曝光：f/2.8，20 秒，ISO 6400');
  expect(text).toMatch(
    /\d\d:\d\d—\d\d:\d\d {2}\[1\] 等流星\n {2}方位 .+，高 .+\n {2}连拍 \d+ 张，预计 4–29 颗/,
  );
  // 约 7.7 小时，每张 21 秒
  expect(text).toMatch(/张数：约 13\d\d 张 RAW，3\d GB/);
  expect(text).toContain('电池：至少 5 块');
  expect(textFor('fixed', 102)).toContain('海拔 3400 米，离地 102 m');
});

test('跟踪：给出赤经赤纬，前景另行曝光', () => {
  const text = textFor('tracked');
  // 英仙座流星雨的辐射点：赤经约 48°，赤纬约 58°
  expect(text).toMatch(/赤道仪对准 赤经 3h 1\dm，赤纬 5[78]°/);
  expect(text).toContain('[景] 前景');
  expect(text).toContain('天黑后先对极轴');
});

test('拼接：逐张列出底图', () => {
  const text = textFor('panorama');
  expect(text).toMatch(/\[底\] 银河底图\n {2}\d 列 × \d 行，共 (\d+) 张，依次为\n {2}1\. 方位/);
});
