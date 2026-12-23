// 화면 설정(#63): 테마와 글자 크기. 빌드한 앱을 데스크톱 headless Chromium으로 확인한다.
// 확인하지 않는 것: 실제 휴대폰의 글자 크기 설정, iOS Safari.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { buildVersions, serve } from './serve.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'display-'));
let server, browser;
before(async () => {
  buildVersions(tmp);
  server = await serve(join(tmp, 'v1'));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.stop();
  rmSync(tmp, { recursive: true, force: true });
});

async function inContext(options, run) {
  const context = await browser.newContext(options);
  const errors = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.base}/`);
    await page.locator('main h1:visible').waitFor();
    await run(page, context);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const settings = (page) => page.getByRole('dialog', { name: '화면 설정' });
async function choose(page, ...names) {
  await page.getByRole('button', { name: '화면 설정' }).click();
  for (const name of names) await settings(page).getByRole('radio', { name }).click();
  await settings(page).getByRole('button', { name: '닫기' }).click();
}
const look = (page) => page.evaluate(() => ({
  text: document.documentElement.dataset.text,
  scheme: getComputedStyle(document.documentElement).colorScheme,
  background: getComputedStyle(document.body).backgroundColor,
  themeColors: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
  stored: { ...localStorage }
}));
const white = 'rgb(255, 255, 255)';
const black = 'rgb(18, 20, 22)';

test('기본은 시스템·크게이고, 고른 값은 새로고침 뒤 첫 화면부터 적용된다', () => inContext({ colorScheme: 'light' }, async (page, context) => {
  assert.deepEqual(await look(page), { text: 'large', scheme: 'light dark', background: white, themeColors: ['#d9dcdf', '#33383d'], stored: {} });
  await choose(page, '어둡게', '아주 크게');
  const chosen = { text: 'xlarge', scheme: 'dark', background: black, themeColors: ['#33383d', '#33383d'], stored: { 'display-theme': 'dark', 'display-text': 'xlarge' } };
  assert.deepEqual(await look(page), chosen);
  // 앱 스크립트를 막아도 인라인 스크립트만으로 적용된다(첫 그리기 전)
  await context.route('**/*.js', (route) => route.abort());
  const bare = await context.newPage();
  await bare.goto(`${server.base}/`, { waitUntil: 'domcontentloaded' });
  assert.deepEqual(await bare.evaluate(() => [document.documentElement.dataset.text, document.querySelector('meta[name="color-scheme"]').content]), ['xlarge', 'dark']);
  await bare.close();
  await context.unroute('**/*.js');
  await page.reload();
  await page.locator('main h1:visible').waitFor();
  assert.deepEqual(await look(page), chosen);
  await page.getByRole('button', { name: '화면 설정' }).click();
  assert.ok(await settings(page).getByRole('radio', { name: '어둡게' }).isChecked());
  assert.ok(await settings(page).getByRole('radio', { name: '아주 크게' }).isChecked());
  // 기본값으로 돌아가면 저장을 지우고 시스템을 따른다
  await settings(page).getByRole('radio', { name: /^시스템/ }).click();
  await settings(page).getByRole('radio', { name: '크게', exact: true }).click();
  assert.deepEqual((await look(page)).stored, {});
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal((await look(page)).background, black);
}));

test('머리글에서 한 번에 밝게·어둡게 바꾸고, 화면 설정과 맞는다', () => inContext({ colorScheme: 'light' }, async (page) => {
  const header = page.locator('header');
  await header.getByRole('button', { name: /^어둡게 ?바꾸기$/ }).click();
  assert.equal((await look(page)).background, black);
  assert.deepEqual((await look(page)).stored, { 'display-theme': 'dark' });
  await page.getByRole('button', { name: '화면 설정' }).click();
  assert.ok(await settings(page).getByRole('radio', { name: '어둡게' }).isChecked());
  await settings(page).getByRole('button', { name: '닫기' }).click();
  // 휴대폰 설정과 같아지면 저장을 지우고 '시스템'으로
  await header.getByRole('button', { name: /^밝게 ?바꾸기$/ }).click();
  assert.equal((await look(page)).background, white);
  assert.deepEqual((await look(page)).stored, {});
  await page.getByRole('button', { name: '화면 설정' }).click();
  assert.ok(await settings(page).getByRole('radio', { name: /^시스템/ }).isChecked());
  await settings(page).getByRole('button', { name: '닫기' }).click();
  // 휴대폰 설정이 바뀌면 버튼의 글자도 따라간다
  await page.emulateMedia({ colorScheme: 'dark' });
  await header.getByRole('button', { name: /^밝게 ?바꾸기$/ }).click();
  assert.deepEqual((await look(page)).stored, { 'display-theme': 'light' });
}));

test('휴대폰이 어두워도 밝게를 고를 수 있고, 다른 탭도 따라온다', () => inContext({ colorScheme: 'dark' }, async (page, context) => {
  const other = await context.newPage();
  await other.goto(`${server.base}/`);
  await other.locator('main h1:visible').waitFor();
  await choose(page, '밝게');
  assert.equal((await look(page)).background, white);
  await other.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'light');
}));

test('저장소가 막혀 있어도 화면에는 적용된다', () => inContext({}, async (page) => {
  await page.evaluate(() => (Storage.prototype.setItem = () => { throw new Error('blocked'); }));
  await choose(page, '어둡게');
  assert.equal((await look(page)).scheme, 'dark');
}));

test('작성 중에 바꿔도 입력과 저장 상태가 그대로이고, 320px 아주 크게에서 넘치지 않는다', () => inContext({ viewport: { width: 320, height: 640 } }, async (page) => {
  await page.getByRole('button', { name: '새 평가 시작' }).click();
  const field = page.locator('#ticket\\:ticket-inspector');
  await field.fill('가짜이름');
  const mark = page.locator('header').getByText(/^\s*저장됨 /);
  await mark.waitFor();
  await choose(page, '아주 크게', '어둡게');
  assert.equal(await field.inputValue(), '가짜이름');
  assert.ok(await mark.isVisible());
  assert.ok(await page.getByRole('button', { name: '화면 설정' }).isVisible());
  for (const button of await page.locator('header').getByRole('button').all()) {
    const { width, height } = await button.boundingBox();
    assert.ok(width >= 48 && height >= 48);
  }
  assert.ok((await page.locator('header').boundingBox()).height <= 160);
  const overflow = () => page.evaluate(() => [document.documentElement, document.querySelector('header'), ...document.querySelectorAll('dialog[open]')].map((e) => e.scrollWidth - e.clientWidth));
  assert.deepEqual(await overflow(), [0, 0]);
  await page.getByRole('button', { name: '화면 설정' }).click();
  assert.deepEqual(await overflow(), [0, 0, 0]);
  for (const row of await settings(page).locator('.check-row').all()) assert.ok((await row.boundingBox()).height >= 48);
}));
