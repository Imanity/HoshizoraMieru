import type { Terrain } from '../core/terrain/elevation-map.ts';

export const TERRAIN_CREDIT = {
  text: '© Mapterhorn',
  url: 'https://mapterhorn.com/attribution',
};

export interface TerrainRequest {
  latitude: number;
  longitude: number;
}

export type TerrainReply = { terrain: Terrain } | { error: string };

/** 下载、解码与计算都在 worker 中进行，不阻塞画面。 */
export function loadTerrain(latitude: number, longitude: number, signal: AbortSignal) {
  return new Promise<Terrain>((resolve, reject) => {
    const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    signal.addEventListener('abort', () => finish(() => reject(signal.reason)), { once: true });
    worker.onerror = (event) => finish(() => reject(new Error(event.message)));
    worker.onmessage = ({ data }: MessageEvent<TerrainReply>) =>
      finish(() => ('terrain' in data ? resolve(data.terrain) : reject(new Error(data.error))));
    worker.postMessage({ latitude, longitude } satisfies TerrainRequest);
  });
}
