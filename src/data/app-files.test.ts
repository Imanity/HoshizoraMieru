import { fakeCaches } from 'keshiki-engine/data/fake-caches';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppFileStore, type AppFiles, digest } from './app-files.ts';

const ROOT = 'https://example.test/app/';
const server = new Map<string, string>();
const download = vi.fn(async (url: string) => {
  const content = server.get(url.slice(ROOT.length));
  return content === undefined ? new Response('', { status: 404 }) : new Response(content);
});
let storage: CacheStorage;

/** 发布一版：服务器上的内容，以及按它生成的清单 */
async function publish(contents: Record<string, string>) {
  server.clear();
  const files: AppFiles = {};
  for (const [path, content] of Object.entries(contents)) {
    server.set(path, content);
    const bytes = new TextEncoder().encode(content);
    files[path] = [await digest(bytes), bytes.length];
  }
  return new AppFileStore(ROOT, files, () => storage.open('app'));
}
const goOffline = () => server.clear();
const read = async (store: AppFileStore, path: string) => (await store.load(path)).text();

beforeEach(() => {
  storage = fakeCaches();
  download.mockClear();
  vi.stubGlobal('fetch', download);
});
afterEach(() => vi.unstubAllGlobals());

it('载入过的文件，断网后仍可读取', async () => {
  const store = await publish({ 'data/moon.jpg': '月面' });
  expect(await read(store, 'data/moon.jpg')).toBe('月面');
  goOffline();
  expect(await read(store, 'data/moon.jpg')).toBe('月面');
  expect(download).toHaveBeenCalledTimes(1);
});

it('必需的只有程序与广角星空；其余列为尚未留存', async () => {
  const store = await publish({
    'assets/a.js': '1',
    'data/stars.bin': '2',
    'data/stars/7.bin': '34',
  });
  await store.loadEssential();
  expect(await store.missing()).toEqual([{ path: 'data/stars/7.bin', bytes: 2 }]);
});

it('更新时只重新下载有变化的文件，并删去旧的', async () => {
  await (await publish({ 'data/stars.bin': '旧', 'data/catalog.json': '不变' })).loadEssential();
  download.mockClear();
  const next = await publish({ 'data/stars.bin': '新', 'data/catalog.json': '不变' });
  await next.loadEssential();
  await next.prune();
  expect(download.mock.calls).toEqual([[`${ROOT}data/stars.bin`, expect.anything()]]);
  expect(await read(next, 'data/stars.bin')).toBe('新');
  expect(await (await storage.open('app')).keys()).toHaveLength(2);
});

it('服务器还在提供旧文件时，不当作新版留存，安装也不算成功', async () => {
  const store = await publish({ 'data/stars.bin': '新' });
  server.set('data/stars.bin', '旧');
  expect(await read(store, 'data/stars.bin')).toBe('旧');
  await expect(store.loadEssential()).rejects.toThrow('data/stars.bin');
});
