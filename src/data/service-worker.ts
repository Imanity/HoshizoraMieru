import { AppFileStore, type AppFiles } from './app-files.ts';

/** 由 tools/offline-plugin.ts 在构建时填入 */
declare const APP_FILES: AppFiles;
declare const INDEX_HTML: string;

// TypeScript 的 DOM 类型不含 Service Worker，两套类型又不能并存，这里只写用到的部分
interface ExtendableEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface ExtendableMessageEvent extends ExtendableEvent {
  readonly data: OfflineRequest;
  readonly ports: readonly MessagePort[];
}
interface WorkerScope {
  readonly registration: ServiceWorkerRegistration;
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: ExtendableMessageEvent) => void): void;
}

/** 页面的请求：列出尚未留存的文件，或留存其中一个 */
export type OfflineRequest = { type: 'missing' } | { type: 'keep'; path: string };
export type OfflineReply = { result: unknown } | { error: string };

/** 野外常有「有信号但不通」的情况，等这么久就改用留存的页面 */
const PAGE_TIMEOUT_MS = 3_000;
/** 最大的文件 3 MB */
const FILE_TIMEOUT_MS = 60_000;

const worker = self as unknown as WorkerScope;
const root = worker.registration.scope;
const files = new AppFileStore(root, APP_FILES, () => caches.open('hoshizora:app'));

/** 有网络时总是最新的页面，因此不需要提示用户更新 */
async function loadPage(request: Request) {
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    if (response.ok) return response;
  } catch {
    // 没有网络，改用留存的
  }
  return new Response(INDEX_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

async function answer(request: OfflineRequest) {
  if (request.type === 'missing') return files.missing();
  const response = await files.load(request.path, AbortSignal.timeout(FILE_TIMEOUT_MS));
  if (!response.ok) throw new Error(`${request.path} 加载失败：${response.status}`);
  return null;
}

worker.addEventListener('install', (event) =>
  event.waitUntil(files.loadEssential().then(() => worker.skipWaiting())),
);

worker.addEventListener('activate', (event) =>
  event.waitUntil(files.prune().then(() => worker.clients.claim())),
);

worker.addEventListener('message', (event) =>
  event.waitUntil(
    answer(event.data).then(
      (result) => event.ports[0].postMessage({ result } satisfies OfflineReply),
      (error) => event.ports[0].postMessage({ error: String(error) } satisfies OfflineReply),
    ),
  ),
);

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  const [url] = request.url.split(/[?#]/);
  if (request.method !== 'GET' || !url.startsWith(root)) return;
  const path = url.slice(root.length);
  if (files.has(path)) event.respondWith(files.load(path, request.signal));
  else if (request.mode === 'navigate') event.respondWith(loadPage(request));
});
