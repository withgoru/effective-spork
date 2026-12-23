import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), sveltekit({
    adapter: adapter(),
    // GitHub Pages는 저장소 이름이 경로가 된다
    paths: { base: '/effective-spork' },
    // 버전은 서비스워커 캐시 이름이다. 배포마다 달라야 하며, 지정하지 않으면 빌드 시각이 쓰인다.
    version: process.env.APP_VERSION ? { name: process.env.APP_VERSION } : undefined
  })]
});
