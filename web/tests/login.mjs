// 로그인·로그아웃·원격 삭제 확인: 진짜 로그인 모드 서버(메일은 시험용 폴더에)와 KTX_SYNC=1 빌드.
// 실행: DATABASE_URL=… npm run test:sync  (표를 만들고 행을 더한다. 가짜 데이터만.) SCREENSHOTS=폴더 면 화면을 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const web = fileURLToPath(new URL('..', import.meta.url));
const server = join(web, '../server');
const API = 'http://127.0.0.1:8766';
const APP = 'http://127.0.0.1:4766/effective-spork/';
const picture = readFileSync(join(web, 'static/icon-512.png'));
const tmp = mkdtempSync(join(tmpdir(), 'login-'));
const outbox = join(tmp, 'outbox');
const env = {
  ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql+psycopg:///ktx_dev', FILES_DIR: join(tmp, 'files'),
  KTX_SECRET_KEY: 'test-only-secret-key-0123456789abcdef', KTX_ALLOWED_HOSTS: 'localhost,127.0.0.1', KTX_MAIL_OUTBOX: outbox
};
delete env.KTX_INSECURE_DEV_AUTH;
const run = randomUUID().slice(0, 8);
const children = [], errors = [];
let browser, operator;

function start(command, args, cwd, extra) {
  children.push(spawn(command, args, { cwd, env: { ...env, ...extra }, detached: true, stdio: ['ignore', 'ignore', 'inherit'] }));
}
async function up(url) {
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

before(async () => {
  execSync('npm run build', { cwd: web, env: { ...process.env, KTX_SYNC: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
  execSync('uv run alembic upgrade head', { cwd: server, env, stdio: ['ignore', 'ignore', 'inherit'] });
  start('uv', ['run', 'uvicorn', 'app.main:create_app', '--factory', '--port', '8766'], server);
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4766', '--strictPort'], web, { KTX_SYNC: '1', KTX_API_URL: API });
  await up(`${API}/api/session`);
  await up(APP);
  browser = await chromium.launch();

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
  await newEvaluation(page, `운영자 ${run}`);
  await until(async () => assert.ok((await serverOpinions(page)).includes(`운영자 ${run}`)));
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

test('메일 코드 로그인, 만료는 지우지 않고, 사용자를 바꿔도 섞이지 않는다', { timeout: 120_000 }, async () => {
  const a = await addUser('a'), b = await addUser('b');
  const [context, page] = await phone();
  await page.getByRole('heading', { name: '로그인' }).waitFor();
  assert.equal(await home(page).count(), 0);
  await shot(page, '01-login-email');
  await page.getByRole('button', { name: '어둡게' }).click();
  await shot(page, '01-login-email-dark');
  await page.getByRole('button', { name: '밝게' }).click();
  await page.getByLabel('이메일').fill(a.email);
  await page.getByRole('button', { name: '접속 코드 받기' }).click();
  await page.getByLabel('접속 코드').waitFor();
  // 메일 앱에 다녀오느라 다시 열려도 코드 입력 화면이다
  await page.reload();
  await page.getByLabel('접속 코드').fill('000000');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.getByText('코드가 맞지 않거나').waitFor();
  await shot(page, '02-login-code-error');
  await page.getByLabel('접속 코드').fill(await mailed(a.email));
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.getByText(`${a.name} · 평가자`).waitFor();
  await shot(page, '04-home');
  await newEvaluation(page, 'A의 의견');
  await onServer(page, ['A의 의견']);

  // 세션 만료: 아무것도 지우지 않고, 작성은 계속된다
  sql(`update login_sessions set last_used_at = now() - interval '91 days' where user_id = '${a.id}'`);
  await page.locator('#end\\:opinion').fill('만료 뒤에 쓴 A의 의견');
  await page.getByText('로그인이 만료됐습니다').waitFor();
  await page.locator('#end\\:opinion').fill('만료 뒤에 더 쓴 A의 의견');
  await page.reload();
  await page.getByText('로그인이 만료됐습니다').waitFor();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), '만료 뒤에 더 쓴 A의 의견');
  assert.deepEqual(await phoneAnswers(page, a.db), ['만료 뒤에 더 쓴 A의 의견']);
  await shot(page, '05-expired');

  // 같은 계정으로 다시 로그인하면 남은 것을 보낸다
  await page.getByRole('button', { name: '다시 로그인' }).click();
  await signIn(page, a);
  await page.getByText(`${a.name} · 평가자`).waitFor();
  await onServer(page, ['만료 뒤에 더 쓴 A의 의견']);
  assert.equal(await page.getByText('로그인이 만료됐습니다').count(), 0);
  await context.setOffline(true);
  await page.locator('#end\\:opinion').fill('보내지 않은 A의 의견');
  sql(`update login_sessions set last_used_at = now() - interval '91 days' where user_id = '${a.id}'`);
  await context.setOffline(false);
  await page.reload();
  await page.getByText('로그인이 만료됐습니다').waitFor();

  // 같은 휴대폰에 B가 로그인한다. A의 것은 남지만 보이지도 보내지지도 않는다.
  await page.getByRole('button', { name: '다시 로그인' }).click();
  await page.getByRole('button', { name: '이메일 다시 입력' }).click().catch(() => {});
  await signIn(page, b);
  await page.getByText(`${b.name} · 평가자`).waitFor();
  await home(page).waitFor();
  assert.equal(await page.getByRole('button', { name: /이어서 작성/ }).count(), 0);
  await newEvaluation(page, 'B의 의견');
  await onServer(page, ['B의 의견']);
  assert.deepEqual(await phoneAnswers(page, a.db), ['보내지 않은 A의 의견']);
  // B는 보내지 않은 것이 없어 바로 로그아웃하고, B의 것만 지워진다
  await resume(page);
  await page.getByText('서버에 보관됨').first().waitFor();
  await logoutButton(page).click();
  await page.getByText('로그아웃했습니다. 이 휴대폰의 내용은 삭제했습니다.').waitFor();
  assert.deepEqual((await stores(page)).filter((n) => n.startsWith('ktx')), [a.db]);

  // A가 다시 로그인하면 남아 있던 것을 A의 계정으로 보낸다
  await signIn(page, a);
  await page.getByText(`${a.name} · 평가자`).waitFor();
  await onServer(page, ['보내지 않은 A의 의견']);
  await context.close();
});

test('로그아웃: 보내지 않은 것을 알리고 취소가 기본, 오프라인에서도 지운다', { timeout: 120_000 }, async () => {
  const c = await addUser('c');
  const [context, page] = await phone();
  await signIn(page, c);
  const stageTab = (name) => page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: new RegExp(`^${name} \\d`) }).click();
  const rateAll = async (count) => {
    const buttons = page.getByRole('button', { name: '보통', exact: true });
    await buttons.nth(count - 1).waitFor();
    for (let i = 0; i < count; i++) await buttons.nth(i).click();
  };
  const fill = async () => {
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
  };
  const panel = page.getByRole('region', { name: '제출', exact: true });

  // 확정 결과가 보이고, 그 뒤에 고친 것은 받지 않는다고 말한다
  await fill();
  await panel.getByRole('button', { name: '제출', exact: true }).click();
  await panel.getByText(/^\s*제출 완료 ·/).waitFor();
  const [{ id, submissionId }] = (await api(operator.page, 'GET', `/review/evaluations?ownerId=${c.id}`)).data.evaluations;
  assert.equal((await api(operator.page, 'POST', `/review/evaluations/${id}/confirm`, { submissionId })).status, 200);
  await page.getByRole('button', { name: '지금 보내기' }).click();
  await panel.getByText('확정됐습니다').waitFor();
  await shot(page, '06-reviewed');
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await page.locator('#end\\:opinion').fill('확정 뒤에 고침');
  await page.getByText('확정·불인정이 끝난 평가라').first().waitFor();
  await resume(page);

  // 오프라인에서 하나는 제출 대기, 하나는 작성 중
  await context.setOffline(true);
  await fill();
  await panel.getByRole('button', { name: '제출', exact: true }).click();
  await panel.getByText('제출 대기 ·').waitFor();
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await resume(page);
  await newEvaluation(page, '보내지 않은 의견');
  await resume(page);
  await logoutButton(page).click();
  await dialog(page).waitFor();
  await dialog(page).getByText('제출 대기 1건').waitFor();
  await dialog(page).getByText(/평가가 2건/).waitFor(); // 작성 중 1건과 확정 뒤에 고친 1건
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), '취소');
  await shot(page, '07-logout-confirm');
  await page.keyboard.press('Enter');
  await dialog(page).waitFor({ state: 'hidden' });
  assert.deepEqual((await stores(page)).filter((n) => n.startsWith('ktx')), [c.db]);
  assert.ok((await phoneAnswers(page, c.db)).includes('보내지 않은 의견'));

  await logoutButton(page).click();
  await dialog(page).getByRole('button', { name: '삭제하고 로그아웃' }).click();
  // 서비스워커가 없는 시험이라 오프라인에서는 화면을 다시 열 수 없다. 삭제는 그 전에 끝난다.
  await until(async () => assert.equal(await page.evaluate(() => localStorage.getItem('effective-spork-account')).catch(() => null), null));
  await context.setOffline(false);
  await page.goto(APP);
  await page.getByRole('heading', { name: '로그인' }).waitFor();
  assert.deepEqual((await stores(page)).filter((n) => n.startsWith('ktx')), []);
  // 알리지 못한 로그아웃은 연결되면 알린다
  await until(async () => assert.equal(sql(`select count(*) from login_sessions where user_id = '${c.id}' and revoked_at is null`), '0'));
  assert.equal(sql(`select count(*) from answers a join evaluations e on e.id = a.evaluation_id where a.value::text like '%보내지 않은 의견%' and e.owner_id = '${c.id}'`), '0');
  await context.close();
});

test('원격 로그아웃은 보내지 않은 것까지 지우고 알린다. 다른 창도 닫힌다', { timeout: 120_000 }, async () => {
  const d = await addUser('d');
  const [context, page] = await phone();
  await signIn(page, d);
  await newEvaluation(page, 'D의 의견');
  await onServer(page, ['D의 의견']);
  const other = await context.newPage();
  other.on('pageerror', (e) => errors.push(e.message));
  await other.goto(APP);
  await other.getByText(`${d.name} · 평가자`).waitFor();

  // 다른 401·403은 지우지 않는다
  await context.route('**/api/**', (route) => route.fulfill({ status: 401, json: { detail: { code: 'session_invalid' } } }));
  await page.locator('#end\\:opinion').fill('서버에 없는 D의 의견');
  await page.getByText('로그인이 만료됐습니다').waitFor();
  await context.unroute('**/api/**');
  await context.route('**/api/**', (route) => route.fulfill({ status: 403, json: { detail: { code: 'session_revoked_wipe', userId: d.id, sessionId: randomUUID() } } }));
  await page.reload();
  await page.getByText('서버가 이 계정의 요청을 받지 않았습니다').first().waitFor();
  await context.unroute('**/api/**');
  assert.deepEqual(await phoneAnswers(page, d.db), ['서버에 없는 D의 의견']);

  await context.setOffline(true);
  const [session] = (await api(operator.page, 'GET', `/users/${d.id}/sessions`)).data.sessions;
  assert.equal((await api(operator.page, 'POST', `/users/${d.id}/sessions/${session.id}/revoke`)).status, 200);
  assert.deepEqual(await phoneAnswers(page, d.db), ['서버에 없는 D의 의견']);
  await context.setOffline(false);
  // 지시를 받은 창은 알림과 함께, 다른 창은 따라서 로그인 화면이 된다
  await page.getByRole('heading', { name: '로그인' }).waitFor();
  await other.getByRole('heading', { name: '로그인' }).waitFor();
  await until(async () => {
    const told = await Promise.all([page, other].map((p) => p.getByText('운영자가 이 기기를 로그아웃해').count()));
    assert.ok(told.some(Boolean));
    if (told[0]) await shot(page, '08-remote-wiped');
    else await shot(other, '08-remote-wiped');
  });
  await until(async () => assert.deepEqual((await stores(page)).filter((n) => n.startsWith('ktx')), []));
  await until(async () => assert.equal((await api(operator.page, 'GET', `/users/${d.id}/sessions`)).data.sessions.find((s) => s.id === session.id).state, 'wiped'));
  assert.equal(sql(`select count(*) from answers where value::text like '%서버에 없는 D%'`), '0');
  await context.close();
});

test('남아 있는 다른 계정의 삭제 지시, 쿠키를 잃은 기기, 비활성 계정', { timeout: 120_000 }, async () => {
  const e = await addUser('e'), f = await addUser('f');
  const [context, page] = await phone();
  await signIn(page, e);
  await newEvaluation(page, 'E의 의견');
  await onServer(page, ['E의 의견']);
  const sessions = async (user) => (await api(operator.page, 'GET', `/users/${user.id}/sessions`)).data.sessions;

  // E의 세션이 만료되고 F가 로그인한 뒤에, 운영자가 E를 원격 로그아웃한다
  sql(`update login_sessions set last_used_at = now() - interval '91 days' where user_id = '${e.id}'`);
  await page.reload();
  await page.getByRole('button', { name: '다시 로그인' }).click();
  await signIn(page, f);
  await page.getByText(`${f.name} · 평가자`).waitFor();
  assert.ok((await stores(page)).includes(e.db));
  const [old] = await sessions(e);
  assert.equal((await api(operator.page, 'POST', `/users/${e.id}/sessions/${old.id}/revoke`)).status, 200);
  await page.reload();
  await until(async () => assert.ok(!(await stores(page)).includes(e.db)));
  await until(async () => assert.equal((await sessions(e))[0].state, 'wiped'));
  await page.getByText(`${f.name} · 평가자`).waitFor();

  // 비활성화한 뒤에 쓴 것은 받지 않고, 지우지 않는다
  await newEvaluation(page, 'F의 의견');
  await onServer(page, ['F의 의견']);
  await resume(page);
  assert.equal((await api(operator.page, 'PATCH', `/users/${f.id}`, { active: false })).status, 200);
  sql(`update users set deactivated_at = now() - interval '2 hours' where id = '${f.id}'`);
  await newEvaluation(page, '비활성 뒤의 F');
  await page.getByText('계정이 비활성화된 뒤에 쓴 내용이라').first().waitFor();
  assert.ok((await phoneAnswers(page, f.db)).includes('비활성 뒤의 F'));
  assert.equal((await api(operator.page, 'PATCH', `/users/${f.id}`, { active: true })).status, 200);

  // 쿠키를 잃은 채 원격 로그아웃됐으면, 로그인할 때 지우고 나서 들어간다
  await context.clearCookies();
  const mine = (await sessions(f)).find((s) => s.state === 'active');
  assert.equal((await api(operator.page, 'POST', `/users/${f.id}/sessions/${mine.id}/revoke`)).status, 200);
  await page.reload();
  await page.getByRole('button', { name: '다시 로그인' }).click();
  await signIn(page, f);
  await page.getByText(`${f.name} · 평가자`).waitFor();
  await page.getByText('이 휴대폰에 있던 내용을 삭제했습니다').waitFor();
  await home(page).waitFor();
  await until(async () => assert.equal((await sessions(f)).find((s) => s.id === mine.id).state, 'wiped'));
  assert.ok(!(await page.getByText('비활성 뒤의 F').count()) && !(await phoneAnswers(page, f.db)).includes('비활성 뒤의 F'));
  assert.deepEqual(errors, []);
  await context.close();
});
