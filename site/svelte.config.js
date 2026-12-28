import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  compilerOptions: { runes: true },
  kit: {
    // Every page is prerendered, 404.html included. Never add an SPA fallback: an unknown URL must be
    // a real 404.
    adapter: adapter({ strict: true }),
    // 404.html is served at any depth, where relative asset paths would break.
    paths: { relative: false },
    alias: { $brand: '../brand/synthara' },
    csp: {
      mode: 'hash',
      directives: {
        'default-src': ['none'],
        'script-src': ['self'],
        // Svelte renders `style:` directives as attributes in the prerendered HTML.
        'style-src': ['self', 'unsafe-inline'],
        'img-src': ['self', 'data:'],
        'font-src': ['self'],
        'connect-src': ['self'],
        'media-src': ['self'],
        'base-uri': ['none'],
        'form-action': ['none'],
      },
    },
  },
};

export default config;
