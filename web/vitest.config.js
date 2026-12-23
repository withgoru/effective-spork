import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// status.svelte.ts의 $state를 컴파일해야 해서 svelte 플러그인만 쓴다
export default defineConfig({
  plugins: [svelte()],
  test: { include: ['src/**/*.test.ts'] }
});
