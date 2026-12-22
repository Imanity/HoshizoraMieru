import { fxy2nest, tu2fxy, vec2za, za2tu } from 'healpix-ts';
import jpeg from 'jpeg-js';
import type { Vec3 } from '../src/core/math/vec3.ts';
import { fetchCached } from './fetch-cached.ts';

export const TILE_SIZE = 512;
const SOURCE = 'https://irsa.ipac.caltech.edu/data/hips/CDS/DSS2/color';

export interface TilePixel {
  tile: number;
  /** 自瓦片南角起，沿东北、西北方向的像素序号 */
  ne: number;
  nw: number;
}

export function locate(dir: Vec3, order: number): TilePixel {
  const { z, a } = vec2za(...dir);
  const { t, u } = za2tu(z, a);
  const { f, x, y } = tu2fxy(2 ** order * TILE_SIZE, t, u);
  return {
    tile: fxy2nest(2 ** order, f, Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE)),
    ne: x % TILE_SIZE,
    nw: y % TILE_SIZE,
  };
}

export async function loadTiles(order: number, tiles: Iterable<number>) {
  const queue = [...new Set(tiles)];
  const images = new Map<number, Uint8Array>();
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let tile = queue.pop(); tile !== undefined; tile = queue.pop()) {
        const path = `Norder${order}/Dir${Math.floor(tile / 10000) * 10000}/Npix${tile}.jpg`;
        const data = await fetchCached(`${SOURCE}/${path}`, `dss/${path}`);
        if (data) images.set(tile, jpeg.decode(data, { useTArray: true }).data);
      }
    }),
  );
  return images;
}
