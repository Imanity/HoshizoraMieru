/** 随应用发布的文件：路径 → [内容摘要, 字节数]，构建时生成 */
export type AppFiles = Record<string, [hash: string, bytes: number]>;

export interface MissingFile {
  path: string;
  bytes: number;
}

/** 程序本身，以及广角下的星空所需的数据；其余数据在用到时，或保存机位时才留存 */
const ESSENTIAL =
  /^(?!data\/)|^data\/(stars\.bin|faint-stars\.jpg|milky-way\.jpg|h-alpha\.jpg|nebulae\.jpg|catalog\.json|constellations\.json)$/;

/** 内容摘要：SHA-256 的前 8 个十六进制数字，足以分辨同一文件的新旧 */
export async function digest(content: BufferSource) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
  return Array.from(hash.slice(0, 4), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * 留存在浏览器中的应用文件。以路径加摘要为键，新旧版本可以并存，
 * 更新时没有变化的文件不必重新下载。
 */
export class AppFileStore {
  constructor(
    private readonly root: string,
    private readonly files: AppFiles,
    private readonly open: () => Promise<Cache>,
  ) {}

  has(path: string) {
    return Object.hasOwn(this.files, path);
  }

  /** 先用留存的；没有则下载并留存 */
  async load(path: string, signal?: AbortSignal): Promise<Response> {
    const cache = await this.open();
    const key = this.keyOf(path);
    const kept = await cache.match(key);
    if (kept) return kept;
    const response = await fetch(this.root + path, { signal });
    if (!response.ok) return response;
    const content = await response.arrayBuffer();
    const type = response.headers.get('content-type');
    const copy = () => new Response(content, type ? { headers: { 'content-type': type } } : {});
    // 刚发布时可能取到旧文件：照常使用，但不能当作新版留存
    if ((await digest(content)) === this.files[path][0])
      await cache.put(key, copy()).catch((error) => console.warn(`${path} 未能留存`, error));
    return copy();
  }

  /** 留存必需的文件；缺一个就不能断网使用，因此报错 */
  async loadEssential() {
    const essential = Object.keys(this.files).filter((path) => ESSENTIAL.test(path));
    await Promise.all(essential.map((path) => this.load(path)));
    const missing = (await this.missing()).filter(({ path }) => ESSENTIAL.test(path));
    if (missing.length > 0) throw new Error(`未能留存 ${missing.map(({ path }) => path)}`);
  }

  /** 尚未留存的文件 */
  async missing(): Promise<MissingFile[]> {
    const kept = await this.keptKeys();
    return Object.entries(this.files)
      .filter(([path]) => !kept.has(this.keyOf(path)))
      .map(([path, [, bytes]]) => ({ path, bytes }));
  }

  /** 删去旧版本的文件 */
  async prune() {
    const cache = await this.open();
    const current = new Set(Object.keys(this.files).map((path) => this.keyOf(path)));
    const stale = [...(await this.keptKeys())].filter((key) => !current.has(key));
    await Promise.all(stale.map((key) => cache.delete(key)));
  }

  private async keptKeys() {
    const requests = await (await this.open()).keys();
    return new Set(requests.map(({ url }) => url));
  }

  private keyOf(path: string) {
    return `${this.root}${path}?${this.files[path][0]}`;
  }
}
