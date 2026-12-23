/** 浏览器可能禁用存储，空间也可能不足；此时照常使用，只是不能记住 */
export function recall(key: string) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.warn('未能读取本机保存的内容', error);
    return null;
  }
}

export function remember(key: string, text: string) {
  try {
    localStorage.setItem(key, text);
  } catch (error) {
    console.warn('未能保存到本机', error);
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
