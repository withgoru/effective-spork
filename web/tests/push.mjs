// 웹 푸시(#98): 로그인 모드 서버와 KTX_SYNC=1 빌드. 서버는 보내는 대신 폴더에 쓴다(KTX_PUSH_OUTBOX).
// 진짜 푸시 서비스에는 연결할 수 없어 브라우저의 구독만 흉내 낸다. 받기·누르기는 진짜 서비스워커에 시킨다.
// 실행: DATABASE_URL=… npm run test:sync. SCREENSHOTS=폴더 면 화면을 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { live } from './live.mjs';

const ecdh = createECDH('prime256v1');
const publicKey = ecdh.generateKeys('base64url');
let pushed;
const t = live(8769, 4769, (tmp) => ((pushed = join(tmp, 'pushed')), { KTX_VAPID_PUBLIC_KEY: publicKey, KTX_PUSH_OUTBOX: pushed }),
  // 기본(headless shell)은 알림 허용을 흉내 내지 못해 서비스워커가 알림을 띄우지 못한다
  { channel: 'chromium' });
const { APP, run, errors, sql, until, phone, shot, api, addUser, signIn, home, logoutButton, dialog } = t;
let operator;
before(async () => {
  await t.setup();
  operator = t.operator.page;
});
after(async () => {
  sql('delete from notice_edits; delete from notice_reads; delete from notices');
  await t.teardown();
});

/** 앞서 실행하다 남은 구독에도 가므로 주소로 고른다 */
const sent = (endpoint) => (existsSync(pushed) ? readdirSync(pushed).map((f) => JSON.parse(readFileSync(join(pushed, f), 'utf8'))).filter((s) => s.endpoint === endpoint) : []);
const count = (user) => Number(sql(`select count(*) from push_subscriptions where user_id = '${user.id}'`));

/** 구독은 이 페이지 안에서만 있는 것처럼 꾸민다. 허용을 묻는 횟수도 센다. */
function fake({ endpoint, p256dh }) {
  window.__asked = 0;
  let permission = localStorage.getItem('fake-permission') ?? 'default';
  Object.defineProperty(Notification, 'permission', { get: () => permission });
  Notification.requestPermission = async () => {
    window.__asked++;
    permission = window.__answer ?? 'granted';
    localStorage.setItem('fake-permission', permission);
    return permission;
  };
  const subscription = () => ({
    options: {},
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth: 'AAAAAAAAAAAAAAAAAAAAAA' } }),
    unsubscribe: async () => (localStorage.removeItem('fake-subscribed'), true)
  });
  PushManager.prototype.getSubscription = async () => (localStorage.getItem('fake-subscribed') ? subscription() : null);
  PushManager.prototype.subscribe = async () => (localStorage.setItem('fake-subscribed', '1'), subscription());
}

test('알림: 눌러야 묻고, 푸시에는 글이 없고, 누르면 그 화면이 열리고, 로그아웃하면 지운다', { timeout: 180_000 }, async () => {
  const a = await addUser('push-a');
  const [context, page] = await phone();
  await context.grantPermissions(['notifications'], { origin: new URL(APP).origin });
  const endpoint = `https://fcm.googleapis.com/send/${run}`;
  await context.addInitScript(fake, { endpoint, p256dh: publicKey });
  await page.reload();
  await signIn(page, a);
  await home(page).waitFor();
  const on = page.getByRole('button', { name: '알림 받기' });
  await on.waitFor();
  await shot(page, 'push-home');
  assert.equal(await page.evaluate(() => window.__asked), 0, '누르기 전에 물었다');
  await on.click();
  await until(async () => assert.equal(count(a), 1));
  await on.waitFor({ state: 'hidden' });

  // 공지를 보내면 종류와 ID만 간다
  const title = `비밀 제목 ${run}`;
  const id = crypto.randomUUID();
  assert.equal((await api(operator, 'PUT', `/notices/${id}`, { title, body: '비밀 내용' })).status, 201);
  await until(async () => assert.deepEqual(sent(endpoint).map((s) => s.payload), [{ kind: 'notice', id }]));

  // 서비스워커가 받아 정해 둔 문구를 보이고, 누르면 열려 있는 앱이 공지로 간다
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page);
  const registrations = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => registrations.push(...e.registrations));
  await cdp.send('ServiceWorker.enable');
  const registrationId = await until(async () => {
    assert.ok(registrations.length);
    return registrations.at(-1).registrationId;
  });
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(APP).origin, registrationId, data: JSON.stringify(sent(endpoint)[0].payload) });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.data.hash]));
  await until(async () => assert.deepEqual(await shown(), [['새 공지가 있습니다', '눌러서 확인해 주세요.', 'notices']]));
  await worker.evaluate(async () => {
    const [notification] = await self.registration.getNotifications();
    self.dispatchEvent(new NotificationEvent('notificationclick', { notification }));
  });
  await page.getByRole('heading', { level: 1, name: '공지사항' }).waitFor();
  await page.getByRole('heading', { name: title }).waitFor();
  await page.getByText('알림을 받고 있습니다').waitFor();
  await shot(page, 'push-on');

  // 일반 설문의 푸시는 그 설문을 연다
  const surveyId = crypto.randomUUID();
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(APP).origin, registrationId, data: JSON.stringify({ kind: 'survey', id: surveyId }) });
  await until(async () => assert.deepEqual(await shown(), [['새 설문이 있습니다', '눌러서 확인해 주세요.', `surveys/${surveyId}`]]));
  await worker.evaluate(async () => {
    const [notification] = await self.registration.getNotifications();
    self.dispatchEvent(new NotificationEvent('notificationclick', { notification }));
  });
  await page.getByRole('link', { name: '설문 목록' }).waitFor();
  assert.equal(new URL(page.url()).hash, `#surveys/${surveyId}`);
  await page.goto(`${APP}#notices`);
  await page.getByText('알림을 받고 있습니다').waitFor();

  // 끄고 다시 켠다
  await page.getByRole('button', { name: '알림 끄기' }).click();
  await until(async () => assert.equal(count(a), 0));
  await page.reload();
  await page.getByRole('button', { name: '알림 받기' }).click();
  await until(async () => assert.equal(count(a), 1));

  await logoutButton(page).click();
  await dialog(page).getByRole('button', { name: /^(로그아웃|삭제하고 로그아웃)$/ }).click();
  await page.getByRole('heading', { name: '로그인' }).waitFor();
  await until(async () => assert.equal(count(a), 0));
  assert.equal(await page.evaluate(() => localStorage.getItem('fake-subscribed')), null);
  assert.deepEqual(errors, []);
  await context.close();
});

test('알림: 차단하면 푸는 법을, 설치하지 않은 아이폰에는 설치하는 법을 알린다', { timeout: 120_000 }, async () => {
  const b = await addUser('push-b');
  const [context, page] = await phone();
  await context.addInitScript(fake, { endpoint: `https://fcm.googleapis.com/send/b-${run}`, p256dh: publicKey });
  await page.reload();
  await signIn(page, b);
  await home(page).waitFor();
  await page.evaluate(() => (window.__answer = 'denied'));
  await page.getByRole('button', { name: '알림 받기' }).click();
  // 처음 화면의 안내는 사라지고 공지 화면에서 설명한다
  await page.getByRole('button', { name: '알림 받기' }).waitFor({ state: 'hidden' });
  await page.goto(`${APP}#notices`);
  await page.getByText('알림이 차단되어 있습니다').waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  await shot(page, 'push-denied');
  assert.equal(count(b), 0);

  await context.addInitScript(() => {
    delete window.PushManager;
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' });
  });
  await page.reload();
  await page.getByText('홈 화면에 설치한 앱').waitFor();
  await shot(page, 'push-ios');
  assert.deepEqual(errors, []);
  await context.close();
});

test('알림: 관리자에게 푸시를 켜지 않은 평가자를 보여준다', { timeout: 60_000 }, async () => {
  await operator.goto(`${APP}#notices`);
  await operator.getByText(/푸시를 켜지 않은 평가자 \d+명/).waitFor();
  assert.ok((await api(operator, 'GET', '/push/missing')).data.users.some((u) => u.name.startsWith('가짜push-')));
});
