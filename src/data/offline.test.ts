import { afterEach, expect, it, vi } from 'vitest';
import type { MissingFile } from './app-files.ts';
import { keepAppFiles } from './offline.ts';
import type { OfflineRequest } from './service-worker.ts';

const FILES = Array.from({ length: 20 }, (_, i) => ({ path: `data/${i}`, bytes: 5 }));

/** 假的 Service Worker：broken 中的文件下载失败，且失败得比别的快 */
function stubWorker(broken: string[]) {
  let missing: MissingFile[] = FILES;
  const answer = async (request: OfflineRequest) => {
    if (request.type === 'missing') return { result: missing };
    if (broken.includes(request.path)) return { error: '断网' };
    await new Promise((resolve) => setTimeout(resolve, 5));
    missing = missing.filter(({ path }) => path !== request.path);
    return { result: null };
  };
  const active = {
    postMessage: async (request: OfflineRequest, [port]: MessagePort[]) =>
      port.postMessage(await answer(request)),
  };
  vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve({ active }) } });
}
afterEach(() => vi.unstubAllGlobals());

it('逐个下载并报告进度', async () => {
  stubWorker([]);
  const onProgress = vi.fn();
  await keepAppFiles(onProgress);
  expect(onProgress).toHaveBeenNthCalledWith(1, 5);
  expect(onProgress).toHaveBeenLastCalledWith(100);
});

it('有文件失败时，等其余的都停下才报告，此后不再更新进度', async () => {
  stubWorker(['data/19']);
  const onProgress = vi.fn();
  await expect(keepAppFiles(onProgress)).rejects.toThrow('还有 1 个文件');
  const { length } = onProgress.mock.calls;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(onProgress).toHaveBeenCalledTimes(length);
});
