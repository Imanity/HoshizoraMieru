import react from '@vitejs/plugin-react';
import { keshikiEngine } from 'keshiki-engine/vite';
import { defineConfig } from 'vitest/config';
import { offline } from './tools/offline-plugin.ts';

export default defineConfig({
  // 相对路径，部署在任何子目录下都可用
  base: './',
  plugins: [react(), keshikiEngine(), offline()],
  // 署名页链接到此文件
  build: { license: { fileName: 'licenses.txt' } },
});
