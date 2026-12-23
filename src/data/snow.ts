import type { GroundLevel } from '../core/terrain/ground-levels.ts';
import type { Skyline } from '../core/terrain/skyline.ts';
import type { SnowPattern } from '../core/terrain/snow-line.ts';

/** 依据哪段时间的影像 */
export type SnowPeriod =
  /** 到此刻为止最近的 */
  | { kind: 'latest' }
  /** 到过去某天为止最近的 */
  | { kind: 'until'; toMs: number }
  /** 往年同期，各年的日期 */
  | { kind: 'past'; datesMs: number[] };

export interface SnowRequest {
  latitude: number;
  longitude: number;
  skyline: Skyline;
  levels: GroundLevel[];
  period: SnowPeriod;
  /** 正在保存机位时，存入的缓存 */
  keepIn?: string;
}

export interface Snow {
  /** 各级地形每格被雪覆盖的比例，0–255 */
  cover: Uint8Array[];
  /** 浮雕各像素被雪覆盖的比例，0–255，供测光 */
  relief: Uint8Array;
  /** 近处积雪的分布 */
  pattern: SnowPattern;
  /** 近处积雪面积的比例 */
  share: number;
  /** 所用影像的日期范围，UTC 毫秒 */
  fromMs: number;
  toMs: number;
  /** 往年同期：有几年的资料，以及其中雪线的最低与最高值 */
  past: { years: number; lines: [lowestM: number, highestM: number] | null } | null;
}

/** 没有可用的影像时 snow 为 null */
export type SnowReply = { snow: Snow | null } | { error: string };

/** 下载、拼合与推算都在 worker 中进行，不阻塞画面。 */
export function loadSnow(request: SnowRequest, signal: AbortSignal) {
  return new Promise<Snow | null>((resolve, reject) => {
    const worker = new Worker(new URL('./snow.worker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    signal.addEventListener('abort', () => finish(() => reject(signal.reason)), { once: true });
    worker.onerror = (event) => finish(() => reject(new Error(event.message)));
    worker.onmessage = ({ data }: MessageEvent<SnowReply>) =>
      finish(() => ('snow' in data ? resolve(data.snow) : reject(new Error(data.error))));
    // 逐项列出，免得把用不到的数据也复制过去
    const levels = request.levels.map(({ sky: _, ...level }) => level);
    worker.postMessage({ ...request, levels });
  });
}
