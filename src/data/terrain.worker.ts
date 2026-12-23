import type { TileLoader } from '../core/terrain/elevation-grid.ts';
import { surveyTerrain } from '../core/terrain/elevation-map.ts';
import { TERRAIN_TILE_SIZE } from '../core/terrain/mercator.ts';
import { loadPeaks } from './peaks.ts';
import { KEPT_MARGIN_M, keep, keptFirst } from './place-cache.ts';
import type { TerrainReply, TerrainRequest } from './terrain.ts';

const TILES = 'https://tiles.mapterhorn.com';
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 2;

/** 公海没有瓦片，答复为 404 */
async function request(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok && response.status !== 404) throw new Error(`${response.status} ${url}`);
  // 内容也在这里读完，中途断开才会重试
  return new Response(await response.blob(), { status: response.status });
}

/** Terrarium 编码：海拔 = R·256 + G + B/256 − 32768 */
async function decode(tile: Response) {
  if (!tile.ok) return new Float32Array(TERRAIN_TILE_SIZE ** 2);
  const image = await createImageBitmap(await tile.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('无法创建二维画布');
  context.drawImage(image, 0, 0);
  image.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return Float32Array.from(
    { length: data.length / 4 },
    (_, i) => data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32_768,
  );
}

async function loadTile(zoom: number, x: number, y: number, keepIn?: string) {
  const url = `${TILES}/${zoom}/${x}/${y}.webp`;
  for (let attempt = 1; ; attempt++) {
    try {
      const tile = await keptFirst(url, () => request(url));
      const elevations = await decode(tile.clone());
      // 解不开的内容不能留在保存的机位里
      if (keepIn) await keep(keepIn, url, tile);
      return elevations;
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<TerrainRequest>) => {
  const { latitude, longitude, keepIn } = data;
  const marginM = keepIn ? KEPT_MARGIN_M : 0;
  let reply: TerrainReply;
  try {
    const peaks = loadPeaks(latitude, longitude, keepIn).catch((error) => {
      console.warn('山峰数据载入失败，尖峰可能偏低', error);
      return null;
    });
    let [started, finished] = [0, 0];
    const loader: TileLoader = async (zoom, x, y) => {
      started++;
      const tile = await loadTile(zoom, x, y, keepIn);
      self.postMessage({ progress: ++finished / started } satisfies TerrainReply);
      return tile;
    };
    reply = { terrain: await surveyTerrain(latitude, longitude, loader, peaks, marginM) };
  } catch (error) {
    reply = { error: String(error) };
  }
  const levels = 'terrain' in reply ? reply.terrain.levels : [];
  const transfer = levels.flatMap((l) => [l.heights, l.normals, l.sky].map(({ buffer }) => buffer));
  self.postMessage(reply, { transfer });
};
