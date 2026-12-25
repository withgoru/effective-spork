// 로그인 모드 브라우저 시험 공용: 진짜 서버(메일은 시험용 폴더에)와 KTX_SYNC=1 빌드를 띄우고, 운영자로 로그인해 둔다.
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const web = fileURLToPath(new URL('..', import.meta.url));
const server = join(web, '../server');
export const picture = readFileSync(join(web, 'static/icon-512.png'));

export function live(apiPort, appPort, extra = () => ({}), launch = {}) {
  const API = `http://127.0.0.1:${apiPort}`;
  const APP = `http://127.0.0.1:${appPort}/effective-spork/`;
  const tmp = mkdtempSync(join(tmpdir(), 'live-'));
  const outbox = join(tmp, 'outbox');
  const env = {
    ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql+psycopg:///ktx_dev', FILES_DIR: join(tmp, 'files'),
    KTX_SECRET_KEY: 'test-only-secret-key-0123456789abcdef', KTX_ALLOWED_HOSTS: 'localhost,127.0.0.1', KTX_MAIL_OUTBOX: outbox, ...extra(tmp)
  };
  delete env.KTX_INSECURE_DEV_AUTH;
  const run = randomUUID().slice(0, 8);
  const children = [], errors = [];
  let browser, operator;

  function start(command, args, cwd, extra) {
    children.push(spawn(command, args, { cwd, env: { ...env, ...extra }, detached: true, stdio: ['ignore', 'ignore', 'inherit'] }));
  }
  async function ready(url) {
    for (let i = 0; i < 200; i++) {
      if (await fetch(url).then((r) => r.status < 500, () => false)) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`no answer from ${url}`);
  }
  const cli = (args) => execSync(`uv run python -m app.cli ${args}`, { cwd: server, env, encoding: 'utf8' });
  const sql = (statement) => execSync(`psql "${env.DATABASE_URL.replace('+psycopg', '')}" -v ON_ERROR_STOP=1 -q -t -A -c "${statement}"`, { encoding: 'utf8' }).trim();
  function totp(uri) {
    const base32 = new URL(uri).searchParams.get('secret').replace(/=/g, '');
    const bits = [...base32].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
    const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
    const step = Buffer.alloc(8);
    step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const digest = createHmac('sha1', key).update(step).digest();
    return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  }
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

  async function phone(options) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(APP);
    return [context, page];
  }
  const shot = async (page, name) => {
    if (!process.env.SCREENSHOTS) return;
    mkdirSync(process.env.SCREENSHOTS, { recursive: true });
    await page.screenshot({ path: join(process.env.SCREENSHOTS, `${name}.png`), fullPage: true });
  };

  /** 그 사람의 쿠키로 서버에 묻는다 */
  const api = (page, method, path, body) => page.evaluate(async ([method, path, body]) => {
    const response = await fetch(`/api${path}`, { method, headers: { 'x-ktx-request': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, data: text ? JSON.parse(text) : null };
  }, [method, path, body]);

  /** 휴대폰에 있는 저장소 이름과, 그 안의 답 */
  const stores = (page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort());
  const phoneAnswers = (page, name) => page.evaluate((name) => new Promise((resolve) => {
    indexedDB.open(name).onsuccess = (e) => {
      const idb = e.target.result;
      idb.transaction('answers').objectStore('answers').getAll().onsuccess = (got) => (idb.close(), resolve(got.target.result.map((a) => a.value)));
    };
  }), name);

  const addUser = async (label) => {
    const email = `${label}-${run}@example.com`;
    const made = await api(operator.page, 'POST', '/users', { users: [{ name: `가짜${label}`, email }] });
    assert.equal(made.status, 201);
    const user = (await api(operator.page, 'GET', '/users')).data.users.find((u) => u.email === email);
    return { ...user, db: `ktx-monitoring-${user.id}` };
  };
  const mailed = (email) => until(() => {
    const found = readdirSync(outbox).map((f) => readFileSync(join(outbox, f), 'utf8')).filter((t) => t.includes(`To: ${email}\n`));
    assert.ok(found.length);
    return found.at(-1).match(/Code: (\d+)/)[1];
  });
  const operatorCode = async (user) => (await api(operator.page, 'POST', `/users/${user.id}/login-code`)).data.code;
  const home = (page) => page.getByRole('button', { name: '새 평가 시작' });

  /** 운영자 발급 코드(8자리)로 로그인한다. 메일 발송의 60초 제한을 피한다. */
  async function signIn(page, user) {
    await page.getByRole('button', { name: '운영자에게 받은 코드가 있어요' }).click();
    await page.getByLabel('이메일').fill(user.email);
    await page.getByLabel('접속 코드').fill(await operatorCode(user));
    await page.getByRole('button', { name: '로그인', exact: true }).click();
  }
  async function newEvaluation(page, text) {
    await home(page).click();
    await page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: /^마무리 \d/ }).click();
    await page.locator('#end\\:opinion').fill(text);
  }
  const serverOpinions = async (page) => {
    const { evaluations } = (await api(page, 'GET', '/evaluations')).data;
    const all = await Promise.all(evaluations.map(async (e) => (await api(page, 'GET', `/evaluations/${e.id}`)).data.answers.find((a) => a.questionId === 'opinion')?.value));
    return all.sort();
  };
  const onServer = (page, expected) => until(async () => assert.deepEqual(await serverOpinions(page), [...expected].sort()));
  const logoutButton = (page) => page.getByRole('button', { name: '로그아웃', exact: true });
  const dialog = (page) => page.getByRole('dialog', { name: '로그아웃할까요?' });
  const resume = async (page) => {
    await page.getByRole('button', { name: '처음으로' }).click();
    await home(page).waitFor();
  };

  /** 승차권부터 마무리까지 채우고 검수 화면에 온다 */
  async function fillAndReview(page) {
    const stageTab = (name) => page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: new RegExp(`^${name} \\d`) }).click();
    const rateAll = async (count) => {
      const buttons = page.getByRole('button', { name: '보통', exact: true });
    await buttons.nth(count - 1).waitFor();
    for (let i = 0; i < count; i++) await buttons.nth(i).click();
    };
    await home(page).click();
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
  }

  async function setup() {
    execSync('npm run build', { cwd: web, env: { ...process.env, KTX_SYNC: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
    execSync('uv run alembic upgrade head', { cwd: server, env, stdio: ['ignore', 'ignore', 'inherit'] });
    start('uv', ['run', 'uvicorn', 'app.main:create_app', '--factory', '--port', String(apiPort)], server);
    start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(appPort), '--strictPort'], web, { KTX_SYNC: '1', KTX_API_URL: API });
    await ready(`${API}/api/session`);
    await ready(APP);
    browser = await chromium.launch(launch);

    // 운영자: 화면에서 8자리 코드와 인증 앱으로 로그인하고, 평가 하나를 만들어 문항 정의를 등록한다
    const email = `op-${run}@example.com`;
    const uri = cli(`create-operator ${email} --name 가짜운영자`).match(/otpauth:\S+/)[0];
    const code = cli(`login-code ${email}`).match(/: (\d{8})/)[1];
    const [context, page] = await phone();
    await page.getByRole('button', { name: '운영자에게 받은 코드가 있어요' }).click();
    await page.getByLabel('이메일').fill(email);
    await page.getByLabel('접속 코드').fill(code);
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await page.getByLabel('인증 앱의 6자리').fill(totp(uri));
    await shot(page, '03-login-staff-totp');
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await page.getByText('· 운영자').waitFor();
    operator = { context, page };
    // 운영자는 관리 화면에서 시작한다. 평가 작성 화면에서 평가 하나를 만든다.
    await page.goto(`${APP}#write`);
    await newEvaluation(page, `운영자 ${run}`);
    await until(async () => assert.ok((await serverOpinions(page)).includes(`운영자 ${run}`)));
  }

  /** 프로세스 그룹(uv가 띄운 uvicorn까지)이 끝날 때까지 기다린다. 남으면 다음 시험이 같은 포트를 못 쓴다 */
  async function stop(child) {
    const signal = (name) => {
      try {
        return process.kill(-child.pid, name);
      } catch {
        return false; // 이미 끝났다
      }
    };
    signal('SIGTERM');
    for (let i = 0; i < 100 && signal(0); i++) await new Promise((r) => setTimeout(r, 100));
    signal('SIGKILL');
  }

  async function teardown() {
    await browser?.close();
    await Promise.all(children.map(stop));
    rmSync(tmp, { recursive: true, force: true });
  }

  return {
    API, APP, run, errors, tmp, env, cli, sql, totp, until, phone, shot, api, stores, phoneAnswers, addUser, mailed, operatorCode, home, signIn,
    newEvaluation, serverOpinions, onServer, logoutButton, dialog, resume, fillAndReview, setup, teardown,
    get operator() { return operator; },
    get browser() { return browser; }
  };
}
