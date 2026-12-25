// 영수증 OCR: 지어낸 영수증을 실제 Tesseract.js로 읽는다. 외부 요청이 없는지, 오프라인에서도 되는지 본다.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { buildVersions, reopen, serve } from './serve.mjs';
import { syntheticReceipt } from './receipt.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'ocr-'));
buildVersions(tmp);
const server = await serve(join(tmp, 'v1'));
const { base } = server;
const browser = await chromium.launch();
try {
  const file = await syntheticReceipt(browser);
  const context = await browser.newContext();
  const outside = [];
  const requested = [];
  context.on('request', (r) => {
    if (r.url().includes('/ocr/')) requested.push(r.url());
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outside.push(r.url());
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // CSP(#117)에 걸리면 콘솔 오류로 남는다
  page.on('console', (m) => m.text().includes('Content Security Policy') && errors.push(m.text()));
  await page.goto(`${base}/`);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const ocrCached = () => page.evaluate(async () => (await (await caches.open('effective-spork-ocr')).keys()).length);
  const start = () => page.getByRole('button', { name: '새 평가 시작' }).click();
  await start();
  const field = (name) => page.locator(`#ticket\\:ticket-${name}`);
  const pick = () => field('receipt').setInputFiles(file);
  const accept = page.getByRole('button', { name: '맞아요, 넣기' });
  assert.equal(await ocrCached(), 0);
  assert.deepEqual(requested, []);
  console.log('ok 설치와 첫 화면에서는 OCR 파일을 받지 않는다');

  // 내려받기가 실패해도 직접 입력은 되고, 다시 고르면 된다
  await context.route('**/ocr/**', (route) => route.abort());
  await context.setOffline(true);
  await pick();
  await page.getByText('글자 읽기 도구를 받지 못했습니다').waitFor();
  await context.setOffline(false);
  await context.unroute('**/ocr/**');
  console.log('ok 내려받기 실패를 알리고 화면은 그대로');

  const pickButton = page.getByRole('button', { name: '영수증 고르기' });
  const focused = () => pickButton.evaluate((b) => b === document.activeElement);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pickButton.click()]);
  assert.equal(chooser.isMultiple(), false);
  console.log('ok 한국어 버튼으로 파일을 고른다');

  // 읽는 중에 그만두면 초점이 고르기 버튼으로 온다
  await context.route('**/ocr/**', () => {});
  await context.setOffline(false);
  await pick();
  await page.getByRole('button', { name: '그만두고 직접 적기' }).click();
  assert.ok(await focused());
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  console.log('ok 그만두기 뒤 초점 유지');

  await field('from').fill('용산');
  let began = Date.now();
  await pick();
  await accept.waitFor();
  console.log(`ok 첫 인식(내려받기 포함, localhost) ${((Date.now() - began) / 1000).toFixed(1)}초`);
  assert.equal(await field('from').inputValue(), '용산');
  assert.equal(await field('to').inputValue(), '', '확인 전에는 넣지 않는다');
  await page.getByRole('definition').filter({ hasText: /^KTX$/ }).waitFor();
  await page.getByRole('button', { name: '아니요, 직접 적을게요' }).click();
  assert.ok(await focused());
  await pick();
  await accept.click();
  assert.ok(await focused());
  const values = {};
  for (const name of ['inspectedAt', 'from', 'to', 'trainType', 'trainNumber']) values[name] = await field(name).inputValue();
  assert.deepEqual(values, { inspectedAt: '2026-11-14T10:00', from: '용산', to: '부산', trainType: 'KTX', trainNumber: '101' });
  console.log('ok 확인한 뒤 빈칸만 채우고 적어 둔 값은 그대로');

  // 저장이 끝나기 전에 새로고침하면 방금 넣은 값을 잃을 수 있다
  await page.locator('header').getByText(/^\s*저장됨 /).waitFor();
  await context.setOffline(true);
  await page.reload();
  await pickButton.waitFor();
  assert.equal(await field('to').inputValue(), '부산');
  began = Date.now();
  await pick();
  await accept.waitFor();
  console.log(`ok 오프라인 인식 ${((Date.now() - began) / 1000).toFixed(1)}초`);
  await page.getByRole('checkbox', { name: /적어 둔 '용산' 대신 넣기/ }).check();
  await accept.click();
  assert.equal(await field('from').inputValue(), '서울', '손댄 칸도 고른 값으로 바뀐다');
  console.log('ok 바꾸기를 고른 칸만 바뀐다');

  // 영수증 이미지는 저장하지 않는다
  const photos = await page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('ktx-monitoring');
    open.onsuccess = () => {
      const count = open.result.transaction('files').objectStore('files').count();
      count.onsuccess = () => resolve(count.result);
    };
  }));
  assert.equal(photos, 0);
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  console.log('ok 이미지 저장 없음, 외부 요청 없음');
  // 새 앱 버전이 적용돼도 OCR 파일은 다시 받지 않는다
  await context.setOffline(false);
  server.setRoot(join(tmp, 'v2'));
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting);
  let next = page;
  for (let i = 0; ; i++) {
    next = await reopen(context, next, `${base}/`);
    if (!(await next.evaluate(() => caches.has('effective-spork-v1')))) break;
    assert.ok(i < 40, '새 버전이 적용되지 않음');
  }
  assert.equal(await next.evaluate(async () => (await (await caches.open('effective-spork-ocr')).keys()).length), 4);
  console.log('ok 새 버전이 적용돼도 OCR 캐시 유지');
  console.log(await next.evaluate(async () => {
    const cache = await caches.open('effective-spork-ocr');
    const rows = [];
    for (const r of await cache.keys()) rows.push(`${r.url.split('/ocr/')[1]} ${(await (await cache.match(r)).blob()).size}`);
    return rows.join('\n');
  }));
} finally {
  await browser.close();
  await server.stop();
  rmSync(tmp, { recursive: true, force: true });
}
