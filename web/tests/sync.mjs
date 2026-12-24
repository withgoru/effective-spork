// 전송 확인: 진짜 서버(server/, 개발 인증)와 PostgreSQL, KTX_SYNC=1 빌드를 vite preview로 내주고 시험한다.
// 실행: DATABASE_URL=postgresql+psycopg://…/… npm run test:sync  (uv 필요. 표를 만들고 행을 더한다. 가짜 데이터만.)
// build/를 덮어쓴다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const web = fileURLToPath(new URL('..', import.meta.url));
const server = join(web, '../server');
const API = 'http://127.0.0.1:8765';
const APP = 'http://127.0.0.1:4765/effective-spork/';
const picture = readFileSync(join(web, 'static/icon-512.png'));
const tmp = mkdtempSync(join(tmpdir(), 'sync-'));
const env = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql+psycopg:///ktx_dev', KTX_INSECURE_DEV_AUTH: '1', FILES_DIR: join(tmp, 'files') };
const children = [];
let browser;

function start(command, args, cwd, extra) {
  // 따로 묶어 띄워, 끝낼 때 이 시험이 띄운 것만 끝낸다
  children.push(spawn(command, args, { cwd, env: { ...env, ...extra }, detached: true, stdio: ['ignore', 'ignore', 'inherit'] }));
}
async function answers(url) {
  for (let i = 0; i < 200; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`no answer from ${url}`);
}
const build = (sync) => execSync('npm run build', { cwd: web, env: { ...process.env, KTX_SYNC: sync }, stdio: ['ignore', 'ignore', 'inherit'] });
const built = () => readdirSync(join(web, 'build'), { recursive: true }).filter((f) => f.endsWith('.js') && !f.startsWith('ocr')).map((f) => readFileSync(join(web, 'build', f), 'utf8')).join('');

before(async () => {
  build('');
  assert.ok(!built().includes('ktx-sync') && !built().includes('/evaluations/'), '기본 빌드에 전송 코드가 있다');
  for (const word of ['session_revoked_wipe', '/login/code', '삭제하고 로그아웃', 'x-ktx-request', 'effective-spork-account']) assert.ok(!built().includes(word), `기본 빌드에 로그인 코드가 있다: ${word}`);
  build('1');
  execSync('uv run alembic upgrade head', { cwd: server, env, stdio: ['ignore', 'ignore', 'inherit'] });
  start('uv', ['run', 'uvicorn', 'app.main:create_app', '--factory', '--port', '8765'], server);
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4765', '--strictPort'], web, { KTX_SYNC: '1', KTX_API_URL: API });
  await answers(`${API}/api/evaluations`);
  await answers(APP);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  for (const child of children) {
    try {
      process.kill(-child.pid);
    } catch {
      // 이미 끝났다
    }
  }
  rmSync(tmp, { recursive: true, force: true });
});

const api = async (path, init) => {
  const response = await fetch(`${API}/api${path}`, init);
  assert.ok(response.ok, `${path} ${response.status}`);
  return response.status === 204 ? undefined : response.json();
};
async function until(check) {
  let last;
  for (let i = 0; i < 100; i++) {
    try {
      return await check();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw last;
}

/** 휴대폰에 저장한 사진(하나)의 SHA-256 */
const phonePhoto = (page) => page.evaluate(() => new Promise((resolve) => {
  indexedDB.open('ktx-monitoring').onsuccess = (e) => {
    const idb = e.target.result;
    idb.transaction('files').objectStore('files').getAll().onsuccess = async (got) => {
      idb.close();
      const digest = await crypto.subtle.digest('SHA-256', got.target.result[0].data);
      resolve([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''));
    };
  };
}));

test('보내기, 오프라인, 충돌, 사진 삭제, 서버에서 삭제', { timeout: 90_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const known = new Set((await api('/evaluations')).evaluations.map((e) => e.id));
  const mark = (text) => page.locator('header').getByText(text).waitFor();
  const opinion = page.locator('#end\\:opinion');
  const value = async (id) => (await api(`/evaluations/${id}`)).answers.find((a) => a.questionId === 'opinion')?.value;

  await page.goto(APP);
  await page.getByRole('button', { name: '새 평가 시작' }).click();
  await page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: /^마무리 \d/ }).click();
  await opinion.fill('처음 의견');
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles({ name: '표.png', mimeType: 'image/png', buffer: picture });
  const id = await until(async () => {
    const found = (await api('/evaluations')).evaluations.find((e) => !known.has(e.id));
    assert.ok(found);
    assert.equal(await value(found.id), '처음 의견');
    // 원본 PNG가 아니라 휴대폰에 저장해 둔 압축본과 같은 바이트를 보낸다
    const [sent] = (await api(`/evaluations/${found.id}`)).photos;
    assert.equal(sent?.type, 'image/jpeg');
    assert.equal(sent.sha256, await phonePhoto(page));
    // 서버가 받았으니 원본은 지웠다
    assert.equal(await page.evaluate(() => new Promise((resolve) => {
      indexedDB.open('ktx-monitoring').onsuccess = (e) => {
        const idb = e.target.result;
        idb.transaction('files').objectStore('files').getAll().onsuccess = (got) => (idb.close(), resolve(got.target.result.filter((f) => f.original).length));
      };
    })), 0);
    return found.id;
  });
  await mark('서버에 보관됨 · 제출 전');

  await context.setOffline(true);
  await opinion.fill('오프라인에서 고침');
  await mark('휴대폰에 저장됨 · 제출 전');
  await page.getByText('인터넷이 연결되면 보냅니다').first().waitFor();
  assert.equal(await value(id), '처음 의견');
  await context.setOffline(false);
  await until(async () => assert.equal(await value(id), '오프라인에서 고침'));
  await mark('서버에 보관됨 · 제출 전');

  // 다른 기기가 먼저 고친 뒤에 이 휴대폰에서 고친다
  await api(`/evaluations/${id}/answers`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: randomUUID(), answers: [{ stageId: 'end', questionId: 'opinion', value: '다른 기기의 의견', localRev: 1, baseServerRev: 2, updatedAt: Date.now() }] })
  });
  await opinion.fill('휴대폰의 의견');
  await page.getByRole('button', { name: '지금 보내기' }).click();
  await page.getByText('이전 답: 다른 기기의 의견').waitFor();
  assert.equal(await value(id), '휴대폰의 의견');
  await page.getByRole('button', { name: /^확인\s*:/ }).click();

  // 응답을 잃은 사이에 다른 기기가 덮으면, 다른 기기의 답이 남았다고 알린다
  await page.route('**/answers', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await opinion.fill('응답을 잃은 의견');
  await page.getByRole('button', { name: '지금 보내기' }).click();
  await until(async () => assert.equal(await value(id), '응답을 잃은 의견'));
  await page.getByText('서버에 연결하지 못했습니다').first().waitFor();
  const rev = (await api(`/evaluations/${id}`)).answers.find((a) => a.questionId === 'opinion').serverRev;
  await api(`/evaluations/${id}/answers`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: randomUUID(), answers: [{ stageId: 'end', questionId: 'opinion', value: '덮어쓴 의견', localRev: 1, baseServerRev: rev - 1, updatedAt: Date.now() }] })
  });
  await page.unroute('**/answers');
  await page.getByRole('button', { name: '지금 보내기' }).click();
  await page.getByText('서버의 답: 덮어쓴 의견').waitFor();
  await page.getByText('휴대폰의 답: 응답을 잃은 의견').waitFor();
  assert.equal(await page.getByText('이 휴대폰의 답이 적용됐고').count(), 0);
  assert.equal(await value(id), '덮어쓴 의견');
  await page.getByRole('button', { name: /^확인\s*:/ }).click();

  await page.getByRole('button', { name: '삭제 사진 1' }).click();
  await page.getByRole('button', { name: '삭제하기' }).click();
  await until(async () => assert.equal((await api(`/evaluations/${id}`)).deletedPhotoIds.length, 1));

  await api(`/evaluations/${id}`, { method: 'DELETE' });
  await opinion.fill('삭제된 뒤에 쓴 의견');
  await page.getByText('서버에서 삭제된 평가라 더 보내지 않습니다.').waitFor();
  await page.reload();
  await opinion.waitFor();
  assert.equal(await opinion.inputValue(), '삭제된 뒤에 쓴 의견');
  assert.deepEqual(errors, []);
  await context.close();
});

test('오프라인에서 제출하고, 서버가 확인한 뒤에만 제출 완료', { timeout: 90_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const known = new Set((await api('/evaluations')).evaluations.map((e) => e.id));
  const stageTab = (name) => page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: new RegExp(`^${name} \\d`) }).click();
  const rateAll = async (count) => {
    const buttons = page.getByRole('button', { name: '보통', exact: true });
    await buttons.nth(count - 1).waitFor();
    for (let i = 0; i < count; i++) await buttons.nth(i).click();
  };

  await page.goto(APP);
  await page.getByRole('button', { name: '새 평가 시작' }).click();
  await page.getByLabel(/^점검일시/).fill('2026-01-02T09:00');
  for (const [name, value] of [['점검자', '가짜'], ['출발역', '대전'], ['도착역', '동대구'], ['열차번호', '1']]) await page.getByLabel(new RegExp(`^${name}`)).fill(value);
  await page.getByLabel(/^점검 노선/).selectOption('경부선');
  await page.getByLabel(/^열차 종류/).selectOption('KTX');
  await page.getByLabel('아니요, 중간 역에서 탔어요').check();
  await page.getByLabel('아니요, 중간 역에서 내렸어요').check();
  await stageTab('운행 중');
  await page.getByRole('textbox', { name: /^대상승무원 성명/ }).fill('미상');
  await page.getByRole('textbox', { name: /^대상승무원 인상착의/ }).fill('안경');
  await rateAll(5);
  await stageTab('도중 하차역');
  await rateAll(5);
  await stageTab('마무리');
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles({ name: '표.png', mimeType: 'image/png', buffer: picture });
  await page.locator('#end\\:opinion').fill('의견 없음');
  await page.getByRole('button', { name: '검수하기' }).click();
  const panel = page.getByRole('region', { name: '제출', exact: true });
  await panel.getByText('아직 제출하지 않았습니다.').waitFor();
  const id = await until(async () => {
    const found = (await api('/evaluations')).evaluations.find((e) => !known.has(e.id));
    assert.ok(found);
    return found.id;
  });
  const head = (text) => page.locator('header').getByText(text, { exact: true }).waitFor();
  await head('서버에 보관됨 · 제출 전');

  await context.setOffline(true);
  await panel.getByRole('button', { name: '제출', exact: true }).click();
  await panel.getByText('제출 대기 · 휴대폰에 저장했습니다. 인터넷이 연결되면 보냅니다.').waitFor();
  assert.equal(await panel.getByText(/^\s*제출 완료 ·/).count(), 0);
  assert.equal((await api(`/evaluations/${id}/submissions`)).submissions.length, 0);
  await head('휴대폰에 저장됨 · 제출 대기');
  // 보내기 전에 고치면 제출은 취소되고, 머리글도 제출된 것처럼 보이지 않는다
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await page.locator('#end\\:opinion').fill('보내기 전에 고침');
  await page.locator('header').getByText('휴대폰에 저장됨 · 제출하지 못함').waitFor();
  await context.setOffline(false);
  await head('서버에 보관됨 · 제출하지 못함');
  assert.equal((await api(`/evaluations/${id}/submissions`)).submissions.length, 0);
  await page.getByRole('button', { name: '검수하기' }).click();
  await panel.getByRole('button', { name: '다시 제출' }).click();
  await panel.getByText(/^\s*제출 완료 ·/).waitFor();
  await head('제출 완료');
  const first = await api(`/evaluations/${id}/submissions`);
  assert.equal(first.submissions.length, 1);
  assert.equal(first.submissions[0].answers.length, 14);
  assert.equal(first.submissions[0].photos.length, 1);
  assert.equal(first.firstReceivedAt, first.submissions[0].receivedAt);

  // 고치면 '제출 후 수정됨', 다시 제출하면 제출본이 하나 더 생긴다
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await page.locator('#end\\:opinion').fill('고친 의견');
  await page.getByRole('button', { name: '처음으로' }).click();
  await page.getByRole('button', { name: /제출 후 수정됨/ }).first().click();
  await page.getByRole('button', { name: '검수하기' }).click();
  await panel.getByText('제출 후 수정됨').waitFor();
  // 응답을 잃어도 다시 보내 한 건만 남는다
  let lost = false;
  await page.route('**/submissions/*', async (route) => {
    if (lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await panel.getByRole('button', { name: '다시 제출' }).click();
  await panel.getByText('서버에 연결하지 못해').waitFor();
  assert.equal(await panel.getByText(/^\s*제출 완료 ·/).count(), 0);
  await panel.getByText(/^\s*제출 완료 ·/).waitFor();
  const second = await api(`/evaluations/${id}/submissions`);
  assert.equal(second.submissions.length, 2);
  assert.equal(second.firstReceivedAt, first.firstReceivedAt);
  assert.equal(second.latestReceivedAt, second.submissions[1].receivedAt);

  // 제출한 뒤에 고친 것이 저장에 실패하면, 저장된 내용이 제출본과 같아도 '제출 완료'가 아니다
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await head('제출 완료');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'answers') throw new DOMException('test', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await page.locator('#end\\:opinion').fill('저장되지 않는 수정');
  await page.getByRole('button', { name: '검수하기' }).click();
  await panel.getByText('고친 내용을 휴대폰에 저장하지 못했고').waitFor();
  assert.equal(await panel.getByText(/^\s*제출 완료 ·/).count(), 0);
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await page.getByRole('button', { name: '처음으로' }).click();
  await page.getByRole('button', { name: /이어서 작성.*제출 후 수정됨/ }).first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

/** 서버가 이 평가를 잃은 것처럼 만든다(이전 시점으로 복구). 시험용 DB에서만. */
function lose(id) {
  const where = `evaluation_id = '${id}'`;
  const statements = [...['submissions', 'deletions', 'photos', 'answer_writes', 'answers'].map((t) => `delete from ${t} where ${where}`), `delete from evaluations where id = '${id}'`];
  execSync(`psql "${env.DATABASE_URL.replace('+psycopg', '')}" -v ON_ERROR_STOP=1 -q -c "${statements.join('; ')}"`, { stdio: ['ignore', 'ignore', 'inherit'] });
}

test('두 번째 기기가 받아 가고, 서버가 잃으면 다시 채운다', { timeout: 90_000 }, async () => {
  const errors = [];
  const open = async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(APP);
    return page;
  };
  const known = new Set((await api('/evaluations')).evaluations.map((e) => e.id));
  const first = await open();
  await first.getByRole('button', { name: '새 평가 시작' }).click();
  await first.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: /^마무리 \d/ }).click();
  await first.locator('#end\\:opinion').fill('첫 기기의 의견');
  await first.locator('input[type=file][accept="image/*"][multiple]').setInputFiles({ name: '표.png', mimeType: 'image/png', buffer: picture });
  const id = await until(async () => {
    const found = (await api('/evaluations')).evaluations.find((e) => !known.has(e.id));
    assert.ok(found);
    const full = await api(`/evaluations/${found.id}`);
    assert.equal(full.photos.length, 1);
    assert.equal(full.answers[0]?.value, '첫 기기의 의견');
    return found.id;
  });

  // 두 번째 기기: 가장 최근 평가로 받아 오고, 사진 바이트도 같다
  const second = await open();
  await second.getByRole('button', { name: /이어서 작성/ }).first().click();
  const opinion = second.locator('#end\\:opinion');
  await opinion.waitFor();
  await until(async () => assert.equal(await opinion.inputValue(), '첫 기기의 의견'));
  await second.getByText('저장한 사진 1장').waitFor();
  assert.equal(await phonePhoto(second), (await api(`/evaluations/${id}`)).photos[0].sha256);

  // 열어 둔 화면도 새 값을 받는다. 이전 답은 알림에 남는다.
  await second.getByRole('button', { name: '지금 보내기' }).click();
  await first.locator('#end\\:opinion').fill('첫 기기에서 다시 고침');
  await until(async () => assert.equal((await api(`/evaluations/${id}`)).answers[0].value, '첫 기기에서 다시 고침'));
  await second.getByRole('button', { name: '지금 보내기' }).click();
  await until(async () => assert.equal(await opinion.inputValue(), '첫 기기에서 다시 고침'));
  await second.getByText('이전 답: 첫 기기의 의견').waitFor();

  // 서버가 평가를 잃으면, 아무것도 더 쓰지 않아도 앱을 다시 열 때 다시 보낸다
  lose(id);
  await first.reload();
  await until(async () => {
    const full = await api(`/evaluations/${id}`);
    assert.equal(full.answers[0]?.value, '첫 기기에서 다시 고침');
    assert.equal(full.photos.length, 1);
  });
  assert.deepEqual(errors, []);
  await first.context().close();
  await second.context().close();
});
