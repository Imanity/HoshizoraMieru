import type { Terrain } from '../core/terrain/elevation-map.ts';

export interface TerrainRequest {
  latitude: number;
  longitude: number;
  /** 正在保存机位时，存入的缓存 */
  keepIn?: string;
}

/** progress 为已下载的瓦片所占的比例 */
export type TerrainReply = { progress: number } | { terrain: Terrain } | { error: string };

/** 下载、解码与计算都在 worker 中进行，不阻塞画面。 */
export function loadTerrain(
  { latitude, longitude, keepIn }: TerrainRequest,
  signal: AbortSignal,
  onProgress?: (fraction: number) => void,
) {
  return new Promise<Terrain>((resolve, reject) => {
    const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    signal.addEventListener('abort', () => finish(() => reject(signal.reason)), { once: true });
    worker.onerror = (event) => finish(() => reject(new Error(event.message)));
    worker.onmessage = ({ data }: MessageEvent<TerrainReply>) => {
      if ('progress' in data) onProgress?.(data.progress);
      else
        finish(() => ('terrain' in data ? resolve(data.terrain) : reject(new Error(data.error))));
    };
    worker.postMessage({ latitude, longitude, keepIn } satisfies TerrainRequest);
  });
}
