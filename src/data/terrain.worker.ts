import { surveyTerrain } from '../core/terrain/elevation-map.ts';
import { TERRAIN_TILE_SIZE } from '../core/terrain/mercator.ts';
import { loadPeaks } from './peaks.ts';
import { createQueue } from './queue.ts';
import type { TerrainReply, TerrainRequest } from './terrain.ts';

const TILES = 'https://tiles.mapterhorn.com';
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 2;

/** 一个机位有近百块瓦片：同时下载会在慢网络下互相拖到超时 */
const enqueue = createQueue(12);

/** 返回瓦片图像；公海没有瓦片（404），返回 null。 */
async function fetchTile(zoom: number, x: number, y: number) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${TILES}/${zoom}/${x}/${y}.webp`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${response.status} ${response.url}`);
      return await response.blob();
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
    }
  }
}

/** Terrarium 编码：海拔 = R·256 + G + B/256 − 32768 */
async function loadTile(zoom: number, x: number, y: number) {
  const tile = await enqueue(() => fetchTile(zoom, x, y));
  if (!tile) return new Float32Array(TERRAIN_TILE_SIZE ** 2);
  const image = await createImageBitmap(tile, {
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

self.onmessage = async ({ data: { latitude, longitude } }: MessageEvent<TerrainRequest>) => {
  let reply: TerrainReply;
  try {
    const peaks = loadPeaks(latitude, longitude).catch((error) => {
      console.warn('山峰数据载入失败，尖峰可能偏低', error);
      return null;
    });
    reply = { terrain: await surveyTerrain(latitude, longitude, loadTile, peaks) };
  } catch (error) {
    reply = { error: String(error) };
  }
  self.postMessage(reply);
};
