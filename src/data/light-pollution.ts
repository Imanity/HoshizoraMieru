import {
  createAtlas,
  type Point,
  tilesAround,
  unpackTile,
} from '../core/photometry/pollution-atlas.ts';

export const LIGHT_POLLUTION_CREDIT = {
  text: 'Falchi 等 2016（CC BY-NC 4.0）',
  url: 'https://doi.org/10.5880/GFZ.1.4.2016.001',
};

/** 地图叠加与天空共用；数据不变，载入一次即可 */
const tiles = new Map<string, Promise<Uint8Array>>();

async function fetchTile(name: string) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/light-pollution/${name}.bin`);
  if (!response.ok || !response.body) throw new Error(`光污染图集加载失败：${response.status}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream('gzip'));
  return unpackTile(new Uint8Array(await new Response(unpacked).arrayBuffer()));
}

function loadTile(name: string) {
  const known = tiles.get(name);
  if (known) return known;
  const tile = fetchTile(name);
  tiles.set(name, tile);
  // 失败的不留存，下次重试
  tile.catch(() => tiles.delete(name));
  return tile;
}

/** 载入四周 radius（弧度）范围内的光污染。 */
export async function loadAtlas(point: Point, radius: number) {
  const names = tilesAround(point, radius);
  const loaded = await Promise.all(names.map(loadTile));
  return createAtlas(new Map(names.map((name, i) => [name, loaded[i]])));
}
