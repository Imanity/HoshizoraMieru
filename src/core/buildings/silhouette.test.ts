import { describe, expect, it } from 'vitest';
import { RAD } from '../math/vec3.ts';
import { litShares } from './lamps.ts';
import { WALL_STRIDE } from './massing.ts';
import { columnAt, silhouetteAltitude, silhouetteOf } from './silhouette.ts';

/** 一面高出眼睛 top 米的墙 */
const wall = (ax: number, ay: number, bx: number, by: number, top: number) =>
  Object.assign(new Float32Array(WALL_STRIDE), [ax, ay, bx, by, -5, top, top]);

const outline = (walls: Float32Array) =>
  silhouetteOf({
    walls,
    wallTints: new Uint8Array((walls.length / WALL_STRIDE) * 4),
    wallOwners: Uint32Array.from({ length: walls.length / WALL_STRIDE }, (_, i) => i),
  });

describe('建筑的轮廓', () => {
  it('正北 100 m 处的墙，正中最高，两侧随距离降低，墙外没有', () => {
    const tops = outline(wall(-100, 100, 100, 100, 50));
    expect(silhouetteAltitude(tops, 0.001)).toBeCloseTo(Math.atan2(50, 100), 3);
    expect(silhouetteAltitude(tops, 330 * RAD)).toBeCloseTo(
      Math.atan2(50, 100 / Math.cos(30 * RAD)),
      2,
    );
    expect(silhouetteAltitude(tops, 47 * RAD)).toBe(silhouetteAltitude(tops, Math.PI));
    expect(silhouetteAltitude(tops, Math.PI)).toBeCloseTo(-Math.PI / 2);
  });

  it('记下墙面所对的方位，与两端的先后无关', () => {
    const south = [wall(-100, 100, 100, 100, 50), wall(100, 100, -100, 100, 50)];
    for (const each of south) expect(Math.cos(outline(each).facings[0])).toBeCloseTo(-1, 5);
    const west = outline(wall(-80, 100, -80, -100, 50)).facings[columnAt(270 * RAD)];
    expect(west).toBeCloseTo(Math.PI / 2, 5);
  });

  it('不足一列宽的墙也算上，重叠处取较高者', () => {
    const far = outline(wall(5000, 0, 5000, -10, 100));
    expect(Math.max(...far.tops)).toBeCloseTo(0.02, 3);
    const both = new Float32Array([...wall(-9, 90, 9, 90, 9), ...wall(-9, 200, 9, 200, 60)]);
    expect(silhouetteAltitude(outline(both), 0.001)).toBeCloseTo(Math.atan2(60, 200), 3);
  });
});

it('亮灯的比例全天连续，深夜最少', () => {
  expect(litShares(0)).toEqual(litShares(24));
  expect(litShares(21)[0]).toBeCloseTo(0.5);
  expect(litShares(3)[0]).toBeLessThan(litShares(22)[0]);
  for (let hour = 0; hour < 24; hour += 0.1) {
    const [now, next] = [litShares(hour), litShares(Math.min(24, hour + 0.1))];
    expect(Math.abs(next[0] - now[0])).toBeLessThan(0.05);
    expect(Math.abs(next[1] - now[1])).toBeLessThan(0.05);
  }
});
