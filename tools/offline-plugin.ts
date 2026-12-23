import { createHash } from 'node:crypto';
import { glob, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, type Plugin } from 'vite';
import type { AppFiles } from '../src/data/app-files.ts';

const ENTRY = 'src/data/service-worker.ts';
const PAGE = 'index.html';

/** 各文件的摘要与大小；算法须与 src/data/app-files.ts 的 digest 一致 */
async function describe(directory: string): Promise<AppFiles> {
  const entries: [string, [string, number]][] = [];
  for await (const entry of glob('**/*', { cwd: directory, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = file.slice(join(directory, '/').length).replaceAll('\\', '/');
    if (path === PAGE) continue;
    const content = await readFile(file);
    const hash = createHash('sha256').update(content).digest('hex').slice(0, 8);
    entries.push([path, [hash, content.length]]);
  }
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** 构建结束后生成 sw.js：其中列出全部文件，并内含首页，使两者始终属于同一版本。 */
export const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  async writeBundle({ dir }) {
    if (!dir) throw new Error('缺少输出目录');
    await build({
      configFile: false,
      publicDir: false,
      logLevel: 'warn',
      define: {
        APP_FILES: JSON.stringify(await describe(dir)),
        INDEX_HTML: JSON.stringify(await readFile(join(dir, PAGE), 'utf8')),
      },
      build: {
        outDir: dir,
        emptyOutDir: false,
        lib: { entry: ENTRY, formats: ['iife'], name: 'worker', fileName: () => 'sw.js' },
      },
    });
  },
});
