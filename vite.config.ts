import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { offline } from './tools/offline-plugin.ts';

/** 固定使用软件渲染，使本机与没有显卡的 CI 结果一致。 */
const SOFTWARE_GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

export default defineConfig({
  // 相对路径，部署在任何子目录下都可用
  base: './',
  plugins: [react(), offline()],
  // 署名页链接到此文件
  build: { license: { fileName: 'licenses.txt' } },
  optimizeDeps: {
    include: [
      'three',
      'zustand',
      'healpix-ts',
      '@photostructure/tz-lookup',
      '@mapbox/vector-tile',
      'pbf',
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'core', include: ['src/**/*.test.ts'], exclude: ['**/*.gl.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'gl',
          include: ['src/**/*.gl.test.ts'],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright({ launchOptions: { channel: 'chrome', args: SOFTWARE_GL } }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
