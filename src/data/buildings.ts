import type { Massing } from '../core/buildings/massing.ts';
import type { Townscape } from '../core/buildings/obstacles.ts';
import type { Point } from '../core/photometry/pollution-atlas.ts';
import type { GroundLevel } from '../core/terrain/ground-levels.ts';

/** 楼脚的高度由最细一级地形求得 */
export type BaseLevel = Pick<
  GroundLevel,
  'zoom' | 'left' | 'top' | 'size' | 'heights' | 'eyeElevationM'
>;

export interface BuildingRequest extends Point {
  /** 不给出时只下载，不生成形体 */
  level?: BaseLevel;
  /** 多载入的宽度，供随后移动，米 */
  marginM: number;
  /** 正在保存机位时，存入的缓存 */
  keepIn?: string;
}

export interface Buildings extends Omit<Massing, 'wallOwners'>, Townscape {
  /** 形体的坐标以这里的眼睛为原点 */
  site: Point & { eyeElevationM: number };
  /** 最低与最高处，相对眼睛，米 */
  lowestM: number;
  highestM: number;
  /** 各处建筑的密集程度，见 core/buildings/built-up.ts */
  builtUp: Uint8Array<ArrayBuffer>;
  /** 载入了多远以内的；城市密集处不到设定的范围，米 */
  reachM: number;
  count: number;
  /** 其中高度为估计的 */
  guessed: number;
}

export type BuildingReply = { id: number } & (
  | { buildings: Buildings | null }
  | { progress: number }
  | { error: string }
);

let worker: Worker | undefined;
let requests = 0;

/**
 * 下载与生成都在 worker 中进行，不阻塞画面。worker 一直保留，其中记着近来用过的瓦片：
 * 在附近移动时不必重新下载。
 */
export function loadBuildings(
  request: BuildingRequest,
  signal: AbortSignal,
  onProgress: (fraction: number) => void = () => {},
) {
  worker ??= new Worker(new URL('./buildings.worker.ts', import.meta.url), { type: 'module' });
  const [target, id] = [worker, ++requests];
  return new Promise<Buildings | null>((resolve, reject) => {
    const finish = (settle: () => void) => {
      target.removeEventListener('message', receive);
      target.removeEventListener('error', fail);
      settle();
    };
    const receive = ({ data }: MessageEvent<BuildingReply>) => {
      if (data.id !== id) return;
      if ('progress' in data) onProgress(data.progress);
      else
        finish(() => ('error' in data ? reject(new Error(data.error)) : resolve(data.buildings)));
    };
    const fail = (event: ErrorEvent) => finish(() => reject(new Error(event.message)));
    target.addEventListener('message', receive);
    target.addEventListener('error', fail);
    signal.addEventListener('abort', () => finish(() => reject(signal.reason)), { once: true });
    target.postMessage({ id, request });
  });
}
