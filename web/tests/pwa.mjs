// 서비스워커 확인: GitHub Pages처럼 /effective-spork/ 아래에서 내주고, 오프라인 실행과 새 버전 적용 시점을 본다.
// 실행: npm run test:e2e   (build/를 다시 만든다)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { buildVersions, serve } from './serve.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'pwa-'));
buildVersions(tmp);
const server = await serve(join(tmp, 'v1'));
const { base } = server;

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
  server.setRoot(join(tmp, 'v2'));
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
  await server.stop();
  rmSync(tmp, { recursive: true, force: true });
}
