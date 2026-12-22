import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { RAD } from '../core/math/vec3.ts';
import type { Peak } from '../core/terrain/elevation-grid.ts';
import { TERRAIN_TILE_SIZE, toPixel } from '../core/terrain/mercator.ts';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const TIMEOUT_MS = 8_000;
/** 10 级收录方圆约 30 km 以上的主要山峰，12 级补全近处的次要山峰 */
const ZOOMS = [10, 12];
/** 图层中还有垭口、山脊等，海拔不代表峰顶 */
const SUMMIT_CLASSES = ['peak', 'volcano'];

async function request(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

async function loadTile(template: string, zoom: number, x: number, y: number): Promise<Peak[]> {
  const url = template
    .replace('{z}', String(zoom))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
  const buffer = await (await request(url)).arrayBuffer();
  const layer = new VectorTile(new PbfReader(buffer)).layers.mountain_peak;
  if (!layer) return [];
  return Array.from({ length: layer.length }, (_, i) => layer.feature(i))
    .filter(isSummit)
    .map((feature) => toPeak(feature, zoom, x, y));
}

const isSummit = ({ properties }: VectorTileFeature) =>
  SUMMIT_CLASSES.includes(String(properties.class)) && typeof properties.ele === 'number';

function toPeak(feature: VectorTileFeature, zoom: number, x: number, y: number): Peak {
  const { geometry } = feature.toGeoJSON(x, y, zoom);
  if (geometry.type !== 'Point') throw new Error(`山峰应为点，实为 ${geometry.type}`);
  const [longitude, latitude] = geometry.coordinates;
  return {
    latitude: latitude * RAD,
    longitude: longitude * RAD,
    elevationM: Number(feature.properties.ele),
  };
}

/** 机位四周带海拔的山峰，来自 OpenStreetMap。同一山峰可能出现多次。 */
export async function loadPeaks(latitude: number, longitude: number): Promise<Peak[]> {
  // 瓦片地址随数据每周更新，须先查询
  const { tiles } = (await (await request(TILEJSON_URL)).json()) as { tiles: string[] };
  const jobs = ZOOMS.flatMap((zoom) => {
    const count = 2 ** zoom;
    const [cx, cy] = toPixel(latitude, longitude, zoom).map((p) =>
      Math.floor(p / TERRAIN_TILE_SIZE),
    );
    return [-1, 0, 1].flatMap((dy) =>
      [-1, 0, 1]
        .filter(() => cy + dy >= 0 && cy + dy < count)
        .map((dx) => loadTile(tiles[0], zoom, (cx + dx + count) % count, cy + dy)),
    );
  });
  return (await Promise.all(jobs)).flat();
}
