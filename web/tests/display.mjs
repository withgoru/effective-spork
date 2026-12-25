// 화면 설정(#63): 테마와 글자 크기. 빌드한 앱을 데스크톱 headless Chromium으로 확인한다.
// 확인하지 않는 것: 실제 휴대폰의 글자 크기 설정, iOS Safari.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

/** 앱 스크립트만 막는다. 첫 화면 전에 설정을 적용하는 display.js는 받는다 */
const appScripts = (url) => url.pathname.endsWith('.js') && !url.pathname.endsWith('/display.js');

test('기본은 시스템·크게이고, 고른 값은 새로고침 뒤 첫 화면부터 적용된다', () => inContext({ colorScheme: 'light' }, async (page, context) => {
  assert.deepEqual(await look(page), { text: 'large', scheme: 'light dark', background: white, themeColors: ['#d9dcdf', '#33383d'], stored: {} });
  await choose(page, '어둡게', '아주 크게');
  const chosen = { text: 'xlarge', scheme: 'dark', background: black, themeColors: ['#33383d', '#33383d'], stored: { 'effective-spork-display-theme': 'dark', 'effective-spork-display-text': 'xlarge' } };
  assert.deepEqual(await look(page), chosen);
  // 앱 스크립트를 막아도 인라인 스크립트만으로 적용된다(첫 그리기 전)
  await context.route(appScripts, (route) => route.abort());
  const bare = await context.newPage();
  await bare.goto(`${server.base}/`, { waitUntil: 'domcontentloaded' });
  assert.deepEqual(await bare.evaluate(() => [document.documentElement.dataset.text, document.querySelector('meta[name="color-scheme"]').content]), ['xlarge', 'dark']);
  await bare.close();
  await context.unroute(appScripts);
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
  assert.deepEqual((await look(page)).stored, { 'effective-spork-display-theme': 'dark' });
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
  assert.deepEqual((await look(page)).stored, { 'effective-spork-display-theme': 'light' });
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

for (const [width, limit] of [[375, 130], [320, 130]]) {
  test(`${width}px 아주 크게: 저장됨·저장 경고가 떠도 머리글이 ${limit}px를 넘지 않는다`, () => inContext({ viewport: { width, height: 700 } }, async (page) => {
    await choose(page, '아주 크게');
    await page.getByRole('button', { name: '새 평가 시작' }).click();
    const field = page.locator('#ticket\\:ticket-inspector');
    const header = page.locator('header');
    const height = async () => (await header.boundingBox()).height;
    await field.fill('가짜');
    await header.getByText(/^\s*저장됨 /).waitFor();
    assert.ok((await height()) <= limit, `저장됨 ${await height()}`);
    await page.evaluate(() => (IDBObjectStore.prototype.put = () => { throw new DOMException('test', 'QuotaExceededError'); }));
    await field.fill('가짜이름');
    const warn = header.getByRole('button', { name: '저장 안 됨 · 보기' });
    await warn.waitFor();
    assert.ok((await height()) <= limit, `경고 ${await height()}`);
    assert.ok((await warn.boundingBox()).height >= 48);
    assert.equal(await header.evaluate((e) => e.scrollWidth - e.clientWidth), 0);
  }));
}

test('접두사가 없던 때의 선택은 옮겨 읽고, 옛 키는 지운다', () => inContext({ colorScheme: 'light' }, async (page, context) => {
  await page.evaluate(() => { localStorage.setItem('display-theme', 'dark'); localStorage.setItem('display-text', 'xlarge'); });
  // 앱 스크립트 없이, 첫 화면 전의 인라인 스크립트가 옮긴다
  await context.route(appScripts, (route) => route.abort());
  await page.reload({ waitUntil: 'domcontentloaded' });
  const now = await look(page);
  assert.deepEqual([now.text, now.scheme, now.stored], ['xlarge', 'dark', { 'effective-spork-display-theme': 'dark', 'effective-spork-display-text': 'xlarge' }]);
  // 새 키가 있으면 새 키가 이긴다
  await page.evaluate(() => localStorage.setItem('display-theme', 'light'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal((await look(page)).scheme, 'dark');
  assert.deepEqual((await look(page)).stored, now.stored);
}));

for (const width of [320, 390]) {
  test(`${width}px: 화면 설정 창은 글자 크기와 밝기를 바꿔도 창과 항목의 자리가 그대로다`, () => inContext({ viewport: { width, height: 700 } }, async (page) => {
    for (const start of ['보통', '아주 크게']) {
      await choose(page, start);
      await page.getByRole('button', { name: '화면 설정' }).click();
      const places = () => settings(page).evaluate((d) => [d, ...d.querySelectorAll('[role="radio"], button')].map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return [x, y + (e === d ? 0 : d.scrollTop), width, height].map(Math.round);
      }));
      const before = await places();
      for (const name of ['보통', '아주 크게', '크게', '밝게', '어둡게', /^시스템/]) {
        await settings(page).getByRole('radio', { name, exact: true }).click();
        assert.deepEqual(await places(), before, `${start} → ${name}`);
      }
      await settings(page).getByRole('button', { name: '닫기' }).click();
    }
  }));
}

// 버튼의 모든 변형을 소스에서 읽어 실제 빌드의 CSS로 그린다. 글자 자리의 픽셀 대비를 잰다.
const variants = [...readFileSync(new URL('../src/lib/ui/button/button.svelte', import.meta.url), 'utf8')
  .match(/variant: \{\n([\s\S]*?)\n\t\t\t\},/)[1].matchAll(/^\s*(\w+): "([^"]*)"/gm)].map(([, name, classes]) => [name, classes]);

for (const [forcedColors, colorScheme] of [['active', 'light'], ['active', 'dark'], ['none', 'light'], ['none', 'dark']]) {
  const mode = forcedColors === 'active' ? 'forced colors' : '보통 화면';
  test(`${mode}(${colorScheme}): 모든 버튼 변형의 글자가 보인다(마우스를 올려도)`, () => inContext({ forcedColors, colorScheme }, async (page) => {
    assert.deepEqual(variants.map(([name]) => name), ['default', 'outline', 'row', 'secondary', 'ghost', 'destructive', 'link']);
    await page.evaluate((list) => {
      const box = document.createElement('div');
      for (const [name, classes] of list) {
        for (const disabled of [false, true]) {
          const button = document.createElement('button');
          button.id = disabled ? `${name}-disabled` : name;
          button.disabled = disabled;
          button.className = `inline-flex border border-transparent px-4 py-3 text-base font-semibold disabled:opacity-50 ${classes}`;
          button.innerHTML = '<span>■■■■</span> 저장';
          box.append(button);
        }
      }
      document.querySelector('main').prepend(box);
    }, variants);
    const contrast = async (button) => {
      const png = await button.locator('span').screenshot();
      return page.evaluate(async (data) => {
        // CSP(#117)는 data: 주소의 fetch를 막으므로 직접 푼다
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }));
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
        context.drawImage(image, 0, 0);
        const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
        const lin = (c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        let low = 1, high = 0;
        for (let i = 0; i < rgba.length; i += 4) {
          const l = 0.2126 * lin(rgba[i]) + 0.7152 * lin(rgba[i + 1]) + 0.0722 * lin(rgba[i + 2]);
          low = Math.min(low, l);
          high = Math.max(high, l);
        }
        return (high + 0.05) / (low + 0.05);
      }, png.toString('base64'));
    };
    for (const button of await page.locator('main > div:first-child > button').all()) {
      const id = await button.getAttribute('id');
      const disabled = await button.isDisabled();
      await page.mouse.move(0, 0);
      const ratios = [await contrast(button)];
      if (!disabled) {
        await button.hover();
        ratios.push(await contrast(button));
      }
      // 비활성은 WCAG 대비 기준의 대상이 아니다. 보이기만 하면 된다
      for (const ratio of ratios) assert.ok(ratio >= (disabled ? 2 : 4.5), `${id}: ${ratio}`);
    }
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `buttons-${forcedColors}-${colorScheme}.png`) });
  }));
}

test('closedby가 없는 브라우저에서도 화면 설정 창은 배경을 누르면 닫힌다', () => inContext({}, async (page, context) => {
  await context.addInitScript(() => delete HTMLDialogElement.prototype.closedBy);
  await page.reload();
  await page.locator('main h1:visible').waitFor();
  await page.getByRole('button', { name: '화면 설정' }).click();
  // 이 Chromium이 스스로 닫지 않게 속성을 지우고 대체 코드만 본다
  await settings(page).evaluate((d) => d.removeAttribute('closedby'));
  const box = await settings(page).boundingBox();
  await page.mouse.click(box.x + 5, box.y + 5); // 창의 여백
  await page.mouse.move(box.x + 5, box.y + 5); // 안에서 누르고 배경에서 뗀다
  await page.mouse.down();
  await page.mouse.move(2, 2);
  await page.mouse.up();
  assert.ok(await settings(page).isVisible());
  await page.mouse.click(2, 2);
  await settings(page).waitFor({ state: 'hidden' });
}));

test('첫 Tab의 건너뛰기 링크는 주소를 바꾸지 않고 본문 제목으로 간다', () => inContext({}, async (page) => {
  const url = page.url();
  await page.keyboard.press('Tab');
  const link = page.getByRole('link', { name: '본문으로 건너뛰기' });
  assert.ok(await link.evaluate((e) => e === document.activeElement && e.getBoundingClientRect().width > 1));
  await page.keyboard.press('Enter');
  assert.ok(await page.getByRole('heading', { level: 1 }).evaluate((e) => e === document.activeElement));
  assert.equal(page.url(), url);
}));
