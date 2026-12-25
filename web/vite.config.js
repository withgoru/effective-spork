import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { dirname } from 'node:path';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';

// 영수증 OCR 파일은 CDN 대신 npm 패키지에서 복사해 같은 주소에서 내준다.
// 경로에 패키지 버전을 넣어, 버전이 바뀌면 주소가 달라지게 한다.
function ocrAssets() {
  const version = (name) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version;
  const dir = `ocr/${['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/kor', '@tesseract.js-data/eng'].map(version).join('-')}`;
  const sources = {
    'worker.min.js': 'tesseract.js/dist/worker.min.js',
    // 기기의 SIMD 지원에 따라 셋 중 하나만 받는다. LSTM 전용판이라 작다.
    ...Object.fromEntries(['', 'simd-', 'relaxedsimd-'].map((v) => [`core/tesseract-core-${v}lstm.wasm.js`, `tesseract.js-core/tesseract-core-${v}lstm.wasm.js`])),
    'lang/kor.traineddata.gz': '@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz',
    'lang/eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'
  };
  rmSync('static/ocr', { recursive: true, force: true });
  const sizes = {};
  for (const [to, from] of Object.entries(sources)) {
    mkdirSync(dirname(`static/${dir}/${to}`), { recursive: true });
    copyFileSync(`node_modules/${from}`, `static/${dir}/${to}`);
    sizes[to] = statSync(`static/${dir}/${to}`).size;
  }
  return { dir, sizes };
}

// 개발용 서버(server/)로 보내는 기능은 KTX_SYNC=1로 만든 것에만 있다. 공개 배포에는 서버가 없다.
// dev·preview는 /api를 그 서버로 넘긴다. 서버에 로그인이 없으므로 이 컴퓨터의 요청만 넘긴다.
const api = {
  '^/api/': {
    target: process.env.KTX_API_URL ?? 'http://127.0.0.1:8000',
    changeOrigin: true,
    bypass: (req) => (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ? undefined : false)
  }
};

export default defineConfig({
  define: { __OCR__: JSON.stringify(ocrAssets()), __SYNC__: JSON.stringify(process.env.KTX_SYNC === '1') },
  server: { proxy: api },
  preview: { proxy: api },
  plugins: [tailwindcss(), sveltekit({
    adapter: adapter(),
    // GitHub Pages는 저장소 이름이 경로가 된다
    paths: { base: '/effective-spork' },
    // 버전은 서비스워커 캐시 이름이다. 배포마다 달라야 하며, 지정하지 않으면 빌드 시각이 쓰인다.
    version: process.env.APP_VERSION ? { name: process.env.APP_VERSION } : undefined,
    // GitHub Pages는 응답 헤더를 정할 수 없어 meta로 넣는다. frame-ancestors는 meta로 안 되므로 서버 배포 때 헤더로 준다.
    csp: {
      mode: 'hash',
      directives: {
        'default-src': ['self'],
        // wasm은 영수증 OCR
        'script-src': ['self', 'wasm-unsafe-eval'],
        'worker-src': ['self'],
        // style 속성(진행률 막대 등)은 해시할 수 없다
        'style-src': ['self', 'unsafe-inline'],
        // blob은 사진 미리보기
        'img-src': ['self', 'blob:'],
        'connect-src': ['self'],
        'object-src': ['none'],
        'base-uri': ['none'],
        'form-action': ['self']
      }
    }
  })]
});
