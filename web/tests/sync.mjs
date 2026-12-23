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
  const photo = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles({ name: '표.jpg', mimeType: 'image/jpeg', buffer: photo });
  const id = await until(async () => {
    const found = (await api('/evaluations')).evaluations.find((e) => !known.has(e.id));
    assert.ok(found);
    assert.equal(await value(found.id), '처음 의견');
    assert.equal((await api(`/evaluations/${found.id}`)).photos[0]?.sha256, createHash('sha256').update(photo).digest('hex'));
    return found.id;
  });
  await mark('✓ 전송 완료');

  await context.setOffline(true);
  await opinion.fill('오프라인에서 고침');
  await mark('✓ 휴대폰에 저장됨');
  await page.getByText('인터넷이 연결되면 보냅니다').first().waitFor();
  assert.equal(await value(id), '처음 의견');
  await context.setOffline(false);
  await until(async () => assert.equal(await value(id), '오프라인에서 고침'));
  await mark('✓ 전송 완료');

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
