import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';
export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss(), svelte(), viteSingleFile()],
  resolve: { alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) } },
  build: {
    minify: false,
    outDir: mode === 'admin' ? 'dist/admin' : 'dist/evaluator',
    rollupOptions: { input: mode === 'admin' ? 'admin.html' : 'index.html' },
  },
}));
