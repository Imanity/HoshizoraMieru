/** 断线或服务器出错后，隔这么久再试 */
const RETRY_AFTER_MS = [1_000, 4_000];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function request(name: string, signal?: AbortSignal) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { signal });
  if (!response.ok) throw new Error(`${name} 加载失败：${response.status}`);
  return response.blob();
}

/** 载入随应用发布的数据（public/data）。野外网络不稳，失败后重试两次。 */
export async function loadAsset(name: string, signal?: AbortSignal): Promise<Blob> {
  for (const delay of RETRY_AFTER_MS) {
    try {
      return await request(name, signal);
    } catch (error) {
      signal?.throwIfAborted();
      console.warn(`${name} 未能载入，稍后重试`, error);
      await sleep(delay);
    }
  }
  return request(name, signal);
}

export const loadJson = async <T>(name: string) =>
  JSON.parse(await (await loadAsset(name)).text()) as T;
