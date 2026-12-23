// 서비스워커 확인: GitHub Pages처럼 /effective-spork/ 아래에서 내주고, 오프라인 실행과 새 버전 적용 시점을 본다.
// 실행: NODE_PATH=$(npm root -g) node tests/pwa.mjs   (Playwright와 Chromium 필요, build/를 다시 만든다)
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const web = new URL('..', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'pwa-'));
for (const v of ['v1', 'v2']) {
  execSync('npm run build', { cwd: web, env: { ...process.env, APP_VERSION: v }, stdio: 'ignore' });
  cpSync(join(web, 'build'), join(tmp, v), { recursive: true });
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
let root = join(tmp, 'v1');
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
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/effective-spork`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  let page = await context.newPage();
  const errors = [];
  const watch = (p) => p.on('pageerror', (e) => errors.push(e.message));
  watch(page);
  const opens = async () => {
    await page.locator('h1').first().waitFor();
    assert.deepEqual(errors, []);
  };
  const cacheNames = () => page.evaluate(() => caches.keys().then((k) => k.sort()));

  await page.goto(`${base}/`);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.evaluate(() => caches.open('other-app'));

  await context.setOffline(true);
  await page.reload();
  await opens();
  for (const path of ['/', '/index.html', '/?source=home']) {
    await page.goto(base + path);
    await opens();
  }
  console.log('ok 첫 방문 뒤 오프라인 실행');

  // 새 버전 배포: 열려 있는 동안에는 대기만 한다.
  await context.setOffline(false);
  root = join(tmp, 'v2');
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting);
  await page.reload();
  await opens();
  assert.ok(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).waiting));
  assert.deepEqual(await cacheNames(), ['effective-spork-v1', 'effective-spork-v2', 'other-app']);
  assert.match(await page.content(), /version: "v1"/);
  console.log('ok 열려 있는 동안 새 버전은 대기');

  // 모두 닫았다가 다시 열면 새 버전이 적용되고 이전 캐시만 지워진다.
  await page.close();
  page = await context.newPage();
  watch(page);
  await context.setOffline(true);
  // 마지막 탭이 닫힌 뒤 활성화까지 잠깐 걸릴 수 있다.
  for (let i = 0; ; i++) {
    await page.goto(`${base}/`);
    if ((await page.content()).includes('version: "v2"')) break;
    assert.ok(i < 20, '새 버전이 적용되지 않음');
    await page.goto('about:blank');
    await page.waitForTimeout(250);
  }
  await opens();
  assert.deepEqual(await cacheNames(), ['effective-spork-v2', 'other-app']);
  console.log('ok 다시 열면 새 버전, 이전 캐시 정리, 다른 앱 캐시 유지');
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
