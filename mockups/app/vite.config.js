import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

// 글꼴이 한 파일 안에 들어가므로 OFL 고지도 같은 파일에 함께 넣는다
const license = readFileSync(new URL('./node_modules/@sun-typeface/suit/LICENSE', import.meta.url), 'utf8');
const fontLicense = { name: 'font-license', transformIndexHtml: (html) => html.replace('</body>', () => `<!--\nSUIT 글꼴 (이 파일에 담겨 있음)\n${license}\n-->\n</body>`) };
export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss(), svelte(), fontLicense, viteSingleFile()],
  resolve: { alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) } },
  build: {
    minify: false,
    outDir: mode === 'admin' ? 'dist/admin' : 'dist/evaluator',
    rollupOptions: { input: mode === 'admin' ? 'admin.html' : 'index.html' },
  },
}));
