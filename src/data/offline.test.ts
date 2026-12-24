import { tileOf } from 'keshiki-engine/core/buildings/high-rises';
import { RAD } from 'keshiki-engine/core/math/vec3';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MissingFile } from './app-files.ts';
import { keepAppFiles, missingBytes } from './offline.ts';
import type { OfflineRequest } from './service-worker.ts';

const FILES = Array.from({ length: 20 }, (_, i) => ({ path: `data/${i}`, bytes: 5 }));
const SHANGHAI = { latitude: 31.24 * RAD, longitude: 121.49 * RAD };

/** 假的 Service Worker：failures 中的文件先失败给定的次数，且失败得比别的快 */
function stubWorker(failures: Record<string, number>, files = FILES) {
  let missing: MissingFile[] = files;
  const answer = async (request: OfflineRequest) => {
    if (request.type === 'missing') return { result: missing };
    if (failures[request.path]-- > 0) return { error: '断网' };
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

/** 快进到结束，返回错误；消息的传递不受假时钟控制，因此逐步推进 */
async function settle(promise: Promise<void>) {
  let settled = false;
  const outcome = promise
    .then(() => null)
    .catch((error: Error) => error)
    .finally(() => {
      settled = true;
    });
  while (!settled) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return outcome;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('逐个下载并报告进度', async () => {
  stubWorker({});
  const onProgress = vi.fn();
  expect(await settle(keepAppFiles(SHANGHAI, onProgress))).toBeNull();
  expect(onProgress).toHaveBeenNthCalledWith(1, 5);
  expect(onProgress).toHaveBeenLastCalledWith(100);
});

it('个别文件偶然失败时自行重试，不必用户再来一次', async () => {
  stubWorker({ 'data/3': 1, 'data/19': 2 });
  const onProgress = vi.fn();
  expect(await settle(keepAppFiles(SHANGHAI, onProgress))).toBeNull();
  expect(onProgress).toHaveBeenLastCalledWith(100);
});

it('始终失败时，等其余的都停下才报告', async () => {
  stubWorker({ 'data/19': 99 });
  const onProgress = vi.fn();
  const error = await settle(keepAppFiles(SHANGHAI, onProgress));
  expect(error?.message).toContain('还有 1 个文件');
  expect(onProgress).toHaveBeenLastCalledWith(95);
});

it('高楼的清单只留机位四周的，别处的不下载', async () => {
  const here = tileOf(SHANGHAI.latitude, SHANGHAI.longitude);
  const files = ['index', here, '75-96'].map((name) => ({
    path: `data/high-rises/${name}.json`,
    bytes: 5,
  }));
  stubWorker({}, files);
  expect(await missingBytes(SHANGHAI)).toBe(10);
  expect(await settle(keepAppFiles(SHANGHAI, () => {}))).toBeNull();
  expect(await missingBytes(SHANGHAI)).toBe(0);
});
