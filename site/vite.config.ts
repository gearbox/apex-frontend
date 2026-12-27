import { fileURLToPath } from 'node:url';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [sveltekit()],
  // The brand assets live next to this package, in brand/synthara.
  server: { fs: { allow: [fileURLToPath(new URL('../brand', import.meta.url))] } },
  // The icons are files to fetch: inlined as data addresses they would sit in the script.
  build: { assetsInlineLimit: (file) => (file.includes('/brand/') ? false : undefined) },
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'] },
});
