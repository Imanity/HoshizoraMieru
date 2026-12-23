import { FACADE, type Massing, WALL_STRIDE } from './massing.ts';

/** 每 1/16° 一列：月亮移过一列约 15 秒，数公里外的塔尖也不会显得太宽 */
export const COLUMNS = 5760;
const COLUMN_WIDTH = (2 * Math.PI) / COLUMNS;
const NOTHING = -Math.PI / 2;

/** 四周建筑的轮廓，由正北向东逐列排列，每列记下看上去最高的一栋 */
export interface Silhouette {
  /** 最高的建筑有多高，弧度；没有建筑处为 −90° */
  tops: Float32Array;
  /** 它的墙脚有多高，弧度 */
  bottoms: Float32Array;
  /** 它有多远，米 */
  distances: Float32Array;
  /** 朝着机位的那面墙，外侧所对的方位，弧度 */
  facings: Float32Array;
  /** 它是否为玻璃幕墙的高楼，0 或 1 */
  curtains: Uint8Array;
  /** 是哪一栋，见 Block.owner */
  owners: Uint32Array;
}

/** 由墙面求轮廓；墙面的坐标以眼睛为原点 */
export function silhouetteOf({
  walls,
  wallTints,
  wallOwners,
}: Pick<Massing, 'walls' | 'wallTints' | 'wallOwners'>): Silhouette {
  const tops = new Float32Array(COLUMNS).fill(NOTHING);
  const bottoms = new Float32Array(COLUMNS).fill(NOTHING);
  const distances = new Float32Array(COLUMNS);
  const facings = new Float32Array(COLUMNS);
  const curtains = new Uint8Array(COLUMNS);
  const owners = new Uint32Array(COLUMNS);
  for (let i = 0; i < walls.length; i += WALL_STRIDE) {
    const [ax, ay, bx, by] = walls.subarray(i, i + 4);
    const ground = walls[i + 10];
    const top = Math.max(walls[i + 5], walls[i + 6]);
    const index = i / WALL_STRIDE;
    const curtain = Number(wallTints[index * 4 + 3] === FACADE.curtain);
    const cross = ax * by - ay * bx;
    const outward = cross > 0 ? -1 : 1;
    const facing = Math.atan2(outward * (by - ay), outward * (ax - bx));
    const raise = (column: number, distance: number) => {
      const c = ((column % COLUMNS) + COLUMNS) % COLUMNS;
      const altitude = Math.atan2(top, distance);
      if (altitude <= tops[c]) return;
      tops[c] = altitude;
      bottoms[c] = Math.atan2(ground, distance);
      distances[c] = distance;
      facings[c] = facing;
      curtains[c] = curtain;
      owners[c] = wallOwners[index];
    };
    const start = (Math.atan2(ax, ay) / (2 * Math.PI)) * COLUMNS;
    const turn = Math.atan2(ay * bx - ax * by, ax * bx + ay * by) / (2 * Math.PI);
    const [from, to] = [start, start + turn * COLUMNS].sort((p, q) => p - q);
    // 远处的一面墙不足一列宽，仍要算上
    raise(Math.floor((from + to) / 2), Math.hypot((ax + bx) / 2, (ay + by) / 2));
    for (let column = Math.ceil(from - 0.5); column + 0.5 <= to; column++) {
      const azimuth = ((column + 0.5) / COLUMNS) * 2 * Math.PI;
      const distance = cross / (Math.sin(azimuth) * (by - ay) - Math.cos(azimuth) * (bx - ax));
      raise(column, distance);
    }
  }
  return { tops, bottoms, distances, facings, curtains, owners };
}

/** 某方位在第几列 */
export const columnAt = (azimuth: number) => {
  const column = Math.floor(azimuth / COLUMN_WIDTH);
  return ((column % COLUMNS) + COLUMNS) % COLUMNS;
};

/** 某方位上建筑的高度，弧度；没有建筑时为 −90° */
export const silhouetteAltitude = (silhouette: Silhouette | null | undefined, azimuth: number) =>
  silhouette ? silhouette.tops[columnAt(azimuth)] : NOTHING;
