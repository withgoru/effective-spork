// 브라우저 시험 공용: 앱을 두 버전으로 빌드하고 GitHub Pages처럼 /effective-spork/ 아래에서 내준다.
import { execSync } from 'node:child_process';
import { cpSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('..', import.meta.url));

/** build/를 다시 만들고 tmp/v1, tmp/v2에 복사한다. */
export function buildVersions(tmp) {
  for (const v of ['v1', 'v2']) {
    execSync('npm run build', { cwd: web, env: { ...process.env, APP_VERSION: v }, stdio: ['ignore', 'ignore', 'inherit'] });
    cpSync(join(web, 'build'), join(tmp, v), { recursive: true });
  }
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

export async function serve(root) {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/effective-spork') return res.writeHead(301, { location: '/effective-spork/', 'cache-control': 'max-age=600' }).end();
    try {
      let file = join(root, pathname.replace(/^\/effective-spork\//, ''));
      if (!pathname.startsWith('/effective-spork/')) throw new Error();
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  const listen = (port) => new Promise((r) => server.listen(port, '127.0.0.1', r));
  await listen(0);
  const { port } = server.address();
  const stop = () => new Promise((r) => (server.listening ? (server.close(r), server.closeAllConnections()) : r()));
  return {
    base: `http://127.0.0.1:${port}/effective-spork`,
    setRoot: (next) => (root = next),
    stop,
    // 같은 포트여야 같은 origin이고 저장한 데이터가 보인다
    start: () => listen(port)
  };
}

/**
 * 탭을 닫고 새 탭에서 연다. 마지막 탭을 닫자마자 열면 Chromium이 대기 중인 서비스워커를 활성화하는 것과 겹쳐,
 * 이동이 서비스워커에 닿지도 않고 멈출 때가 있다(#54). 잠깐 기다렸다 열고, 멈추면 또 다른 새 탭에서 다시 연다.
 */
export async function reopen(context, page, url, prepare = () => {}) {
  await page.close();
  for (let attempt = 1; ; attempt++) {
    await new Promise((r) => setTimeout(r, 500));
    const next = await context.newPage();
    prepare(next);
    try {
      await next.goto(url, { timeout: 10_000 });
      return next;
    } catch (error) {
      if (error.name !== 'TimeoutError' || attempt === 3) throw error;
      console.log(`# 새 탭 열기가 멈춰 다시 엽니다 (#54, ${attempt}번째)`);
      await next.close();
    }
  }
}
