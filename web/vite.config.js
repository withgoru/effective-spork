import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), sveltekit({
    adapter: adapter(),
    // GitHub Pages는 저장소 이름이 경로가 된다
    paths: { base: '/effective-spork' },
    version: { name: process.env.APP_VERSION ?? 'dev' }
  })]
});
