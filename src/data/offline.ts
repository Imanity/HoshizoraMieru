import { FAR_M } from 'keshiki-engine/core/buildings/far-towers';
import type { Point } from 'keshiki-engine/core/photometry/pollution-atlas';
import { isElsewhere } from 'keshiki-engine/data/high-rises';
import { isLandmarkElsewhere } from 'keshiki-engine/data/landmarks';
import { retry } from 'keshiki-engine/data/retry';
import type { MissingFile } from './app-files.ts';
import type { OfflineReply, OfflineRequest } from './service-worker.ts';

/** 同时下载的文件数 */
const PARALLEL = 6;

/** 开发服务器不提供 sw.js；非 https 的页面与部分隐私模式不支持 */
export const canWorkOffline =
  import.meta.env.PROD && 'serviceWorker' in navigator && 'caches' in globalThis;

export const registerServiceWorker = () =>
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);

async function ask<T>(request: OfflineRequest): Promise<T> {
  const { active } = await navigator.serviceWorker.ready;
  const { port1, port2 } = new MessageChannel();
  const reply = new Promise<OfflineReply>((resolve) => {
    port1.onmessage = ({ data }) => resolve(data);
  });
  active?.postMessage(request, [port2]);
  const answer = await reply;
  port1.close();
  if ('error' in answer) throw new Error(answer.error);
  return answer.result as T;
}

/** 在某处要用、还没有存到本机的 */
const missingFiles = async (place: Point) =>
  (await ask<MissingFile[]>({ type: 'missing' })).filter(
    ({ path }) => !isElsewhere(path, place, FAR_M) && !isLandmarkElsewhere(path, place),
  );
const sizeOf = (files: MissingFile[]) => files.reduce((sum, { bytes }) => sum + bytes, 0);

/** 随应用发布的数据中，在某处要用、还没有存到本机的字节数 */
export const missingBytes = async (place: Point) => sizeOf(await missingFiles(place));

/** 把随应用发布、在某处要用的数据全部存到本机；中断后再次调用会接着下载。 */
export async function keepAppFiles(place: Point, onProgress: (doneBytes: number) => void) {
  const files = await missingFiles(place);
  const queue = [...files];
  let done = 0;
  const work = async () => {
    for (let file = queue.pop(); file; file = queue.pop()) {
      const { path } = file;
      await retry(() => ask({ type: 'keep', path }));
      done += file.bytes;
      onProgress(done);
    }
  };
  // 等全部停下再报告：否则失败之后，其余的还会继续更新进度
  await Promise.allSettled(Array.from({ length: PARALLEL }, work));
  const left = await missingFiles(place);
  if (left.length > 0) throw new Error(`还有 ${left.length} 个文件没有存到本机`);
}
