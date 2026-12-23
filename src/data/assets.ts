import { retry } from './retry.ts';

async function request(name: string, signal?: AbortSignal) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { signal });
  if (!response.ok) throw new Error(`${name} 加载失败：${response.status}`);
  return response.blob();
}

/** 载入随应用发布的数据（public/data） */
export const loadAsset = (name: string, signal?: AbortSignal) =>
  retry(() => request(name, signal), signal);

export const loadJson = async <T>(name: string) =>
  JSON.parse(await (await loadAsset(name)).text()) as T;
