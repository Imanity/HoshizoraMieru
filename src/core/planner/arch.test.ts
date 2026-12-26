import { celestialToHorizontal } from 'keshiki-engine/core/astro/ephemeris';
import { fromGalactic } from 'keshiki-engine/core/astro/galactic';
import { fromHorizontal, toHorizontal } from 'keshiki-engine/core/astro/horizontal';
import { rotate } from 'keshiki-engine/core/math/mat3';
import { RAD } from 'keshiki-engine/core/math/vec3';
import {
  type Aim,
  type CameraSetup,
  cameraView,
  contains,
} from 'keshiki-engine/core/optics/camera';
import { ndcToDirection } from 'keshiki-engine/core/optics/projection';
import type { Skyline } from 'keshiki-engine/core/terrain/skyline';
import { describe, expect, it } from 'vitest';
import { type ArchOptions, captureCost, galacticArch, lowestHorizon, planArch } from './arch.ts';

const ridge = (altitude: number): Skyline => ({
  azimuthCount: 360,
  foot: new Float32Array(360),
  top: new Float32Array(360).fill(altitude),
  relief: new Uint16Array(),
  bounds: new Uint8Array(),
  treetops: null,
});
const site = { latitude: 29.99 * RAD, longitude: 100.27 * RAD, elevationM: 4000 };
const fullFrame = { widthMm: 36, heightMm: 24, megapixels: 24 };
const options: ArchOptions = {
  overlap: 0.3,
  skyMargin: 12 * RAD,
  groundMargin: 10 * RAD,
  grid: null,
};
const skyAt = (clock: string) =>
  celestialToHorizontal(Date.parse(`2027-04-07T${clock}:00+08:00`), site);
const portrait = (focalLengthMm: number): CameraSetup => ({
  sensor: fullFrame,
  focalLengthMm,
  portrait: true,
});

describe('试算表', () => {
  it.each([
    ['02:30', 17.3, ['4×1', '5×1', '6×1', '8×1']],
    ['03:30', 30.3, ['4×1', '5×1', '6×1', '8×1']],
    ['04:30', 43.3, ['4×1', '5×1', '6×1', '8×2']],
  ])('%s 拱顶 %d°', (clock, altitudeDeg, expected) => {
    const arch = galacticArch(skyAt(clock));
    expect(arch.altitude / RAD).toBeCloseTo(altitudeDeg, 1);
    const grids = [14, 20, 24, 35].map((focalLengthMm) => {
      const { needed } = planArch(arch, 0, portrait(focalLengthMm), options);
      return `${needed.cols}×${needed.rows}`;
    });
    expect(grids).toEqual(expected);
  });
});

it('拱顶是银道面上最高的一点', () => {
  const sky = skyAt('03:30');
  const plane = Array.from({ length: 3600 }, (_, i) =>
    toHorizontal(rotate(sky, fromGalactic(i * 0.1 * RAD, 0))),
  );
  const [azimuth, altitude] = plane.reduce((a, b) => (b[1] > a[1] ? b : a));
  const arch = galacticArch(sky);
  expect(arch.altitude).toBeCloseTo(altitude, 5);
  expect(Math.abs(arch.azimuth - azimuth)).toBeLessThan(0.1 * RAD);
});

/** 从低垂到越过天顶，含长焦、横拍与不同的地平线 */
const cases = [5, 17, 30, 43, 65, 75, 88].flatMap((altitudeDeg) =>
  [14, 24, 50, 135].flatMap((focalLengthMm) =>
    [true, false].flatMap((isPortrait) =>
      [-2, 0, 8].map((horizonDeg) => ({ altitudeDeg, focalLengthMm, isPortrait, horizonDeg })),
    ),
  ),
);

describe('拼接方案', () => {
  const solve = ({
    altitudeDeg,
    focalLengthMm,
    isPortrait,
    horizonDeg,
  }: (typeof cases)[number]) => {
    const camera = { sensor: fullFrame, focalLengthMm, portrait: isPortrait };
    const arch = { azimuth: 4.8, altitude: altitudeDeg * RAD };
    return { camera, arch, plan: planArch(arch, horizonDeg * RAD, camera, options) };
  };

  it.each(cases)('盖住银道面两侧各 11°，直到地平线以下 9° %o', (setup) => {
    const { camera, arch, plan } = solve(setup);
    const views = plan.tiles.map((aim) => cameraView(camera, aim));
    const lowest = (setup.horizonDeg - 9) * RAD;
    // 以拱桥为赤道的坐标系：along 沿拱桥，across 离开拱桥
    const pole = fromHorizontal(arch.azimuth + Math.PI, Math.PI / 2 - arch.altitude);
    const apex = fromHorizontal(arch.azimuth, arch.altitude);
    const end = fromHorizontal(arch.azimuth + Math.PI / 2, 0);
    const missed = [];
    for (let along = -100; along <= 100; along += 2)
      for (let across = -11; across <= 11; across += 1) {
        const [s, t] = [along * RAD, across * RAD];
        const point = [0, 1, 2].map(
          (i) =>
            Math.cos(t) * (Math.cos(s) * apex[i] + Math.sin(s) * end[i]) + Math.sin(t) * pole[i],
        ) as [number, number, number];
        const [azimuth, altitude] = toHorizontal(point);
        const aside = Math.abs(azimuth - arch.azimuth);
        const offset = Math.min(aside, 2 * Math.PI - aside) / RAD;
        // 低垂的拱桥两端几乎贴着地平线延伸，只要求盖住左右各 90° 再加余量；地景只求衬托拱桥
        const required =
          altitude < setup.horizonDeg * RAD ? 90 : setup.altitudeDeg > 70 ? 180 : 101;
        if (altitude < lowest || offset > required) continue;
        if (!views.some((view) => contains(view, point))) missed.push([along, across]);
      }
    expect(missed).toEqual([]);
  });

  it.each(cases)('相邻两张共有的画面不少于设定值 %o', (setup) => {
    const { camera, plan } = solve(setup);
    /** a 的画面有多少也在 b 中；skyOnly 时不计地面，除非画面大半是地面 */
    const shared = (a: Aim, b: Aim, skyOnly: boolean) => {
      const [from, to] = [cameraView(camera, a), cameraView(camera, b)];
      const points = Array.from({ length: 41 * 41 }, (_, i) =>
        ndcToDirection((i % 41) / 20 - 1, Math.floor(i / 41) / 20 - 1, from),
      );
      const sky = points.filter((point) => Math.asin(point[2]) > setup.horizonDeg * RAD);
      const counted = skyOnly && sky.length > points.length / 2 ? sky : points;
      return counted.filter((point) => contains(to, point)).length / counted.length;
    };
    for (const [i, { altitude, azimuths, stepAzimuth }] of plan.rows.entries()) {
      const tile = { azimuth: 1, altitude, roll: 0 };
      const beside = { ...tile, azimuth: 1 + stepAzimuth };
      if (azimuths.length > 1)
        expect(shared(tile, beside, true)).toBeGreaterThanOrEqual(options.overlap);
      if (i === 0) continue;
      const below = { ...tile, altitude: plan.rows[i - 1].altitude };
      expect(shared(tile, below, false)).toBeGreaterThanOrEqual(options.overlap);
    }
  });

  it('按靠近地平线的一行开始，隔行反向', () => {
    const { plan } = solve({ altitudeDeg: 43, focalLengthMm: 35, isPortrait: true, horizonDeg: 0 });
    const { cols } = plan.needed;
    expect(plan.tiles).toHaveLength(cols * 2);
    expect(plan.tiles[0].altitude).toBeLessThan(plan.tiles[cols].altitude);
    expect(plan.tiles[cols].azimuth).toBeCloseTo(plan.tiles[cols - 1].azimuth, 9);
  });

  it('锁定的行列不足时，仍保持重叠并标明盖不住', () => {
    const arch = { azimuth: 4.8, altitude: 43 * RAD };
    const locked = planArch(arch, 0, portrait(35), { ...options, grid: { cols: 5, rows: 1 } });
    expect(locked.tiles).toHaveLength(5);
    expect(locked.complete).toBe(false);
    expect(locked.rows[0].stepAzimuth).toBeLessThanOrEqual(25 * RAD);
    const roomy = planArch(arch, 0, portrait(35), { ...options, grid: { cols: 10, rows: 2 } });
    expect(roomy.complete).toBe(true);
  });
});

it('天际线取拱桥范围内的最低处', () => {
  const skyline = ridge(5 * RAD);
  skyline.top[90] = -1 * RAD;
  expect(lowestHorizon({ azimuth: 90 * RAD, altitude: 1 }, skyline)).toBeCloseTo(-1 * RAD, 6);
  expect(lowestHorizon({ azimuth: 270 * RAD, altitude: 1 }, skyline)).toBeCloseTo(5 * RAD, 6);
  expect(lowestHorizon({ azimuth: 0, altitude: 1 }, null)).toBe(0);
});

it('12 张、每张 20 秒的一组约 5 分钟，其间天空转过约 1.2°', () => {
  const { seconds, rotation } = captureCost(12, 20);
  expect(seconds).toBe(295);
  expect(rotation / RAD).toBeCloseTo(1.23, 2);
});
