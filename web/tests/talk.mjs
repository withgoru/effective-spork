// 공지·문의 화면(#95): 진짜 로그인 모드 서버와 KTX_SYNC=1 빌드.
// 실행: DATABASE_URL=… npm run test:sync. SCREENSHOTS=폴더 면 화면을 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { live } from './live.mjs';

const t = live(8768, 4768);
const { APP, run, errors, sql, until, phone, shot, api, stores, addUser, signIn, home, logoutButton, dialog } = t;
let operator;
before(async () => {
  await t.setup();
  operator = t.operator.page;
});
after(async () => {
  // 중요 공지가 남으면 다음에 실행할 때 다른 시험의 평가자 화면에 창이 뜬다
  sql('delete from notice_edits; delete from notice_reads; delete from notices');
  await t.teardown();
});

const heading = (page, name) => page.getByRole('heading', { level: 1, name });
const menu = async (page, name) => {
  await page.getByRole('button', { name: /^메뉴/ }).click();
  await page.getByRole('dialog', { name: '메뉴' }).getByRole('link', { name }).click();
};
const staffGo = async (page, name) => {
  const button = page.getByRole('button', { name: '메뉴' });
  const link = page.getByRole('navigation', { name: '관리 메뉴' }).getByRole('link', { name });
  await until(async () => {
    if (await button.isVisible()) await button.click({ timeout: 500 });
    await link.click({ timeout: 500 });
  });
  await heading(page, name).waitFor();
};
/** 창 크기를 바꾼 직후에는 관리 메뉴를 다시 재는 중일 수 있다 */
const fits = (page, name) => until(async () => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(over, 0, `${name}: ${over}px 넘침`);
});
const outbox = (page, name) => page.evaluate((name) => new Promise((resolve) => {
  indexedDB.open(name).onsuccess = (e) => {
    const idb = e.target.result;
    idb.transaction('outbox').objectStore('outbox').getAll().onsuccess = (got) => (idb.close(), resolve(got.target.result));
  };
}), name);
/** 계정 저장소의 outbox에서 그 동작이 그 접두사의 키를 만나면 실패하게 한다. window.__broken을 비우면 정상 */
const breakOutbox = (page, methods, prefix) => page.evaluate(([methods, prefix]) => {
  window.__broken = prefix;
  for (const method of methods) {
    if (IDBObjectStore.prototype[method].breakable) continue;
    const original = IDBObjectStore.prototype[method];
    const breakable = function (value, ...rest) {
      const key = typeof value === 'string' ? value : value?.key;
      if (window.__broken && this.name === 'outbox' && String(key).startsWith(window.__broken)) throw new DOMException('시험', 'QuotaExceededError');
      return original.call(this, value, ...rest);
    };
    breakable.breakable = true;
    IDBObjectStore.prototype[method] = breakable;
  }
}, [methods, prefix]);
const mend = (page) => page.evaluate(() => (window.__broken = ''));
/** 휴대폰에 받아 둔 공지 */
const cachedNotices = (page, name) => page.evaluate((name) => new Promise((resolve) => {
  indexedDB.open(name).onsuccess = (e) => {
    const idb = e.target.result;
    idb.transaction('meta').objectStore('meta').get('talk:notices').onsuccess = (got) => (idb.close(), resolve(JSON.stringify(got.target.result ?? null)));
  };
}), name);
const count = (table, column, text) => Number(sql(`select count(*) from ${table} where ${column} = '${text}'`));

test('공지: 쓰고 보내기, 중요 공지 창, 확인, 누가 확인했는지', { timeout: 180_000 }, async () => {
  const a = await addUser('talk-a');
  const title = `사진 첨부 기한 안내 ${run}`;
  await operator.setViewportSize({ width: 1280, height: 900 });
  await operator.goto(`${APP}#list`);
  await staffGo(operator, '공지');
  await operator.getByLabel('제목 (필수)').fill(title);
  await operator.getByLabel('내용 (필수)').fill('승차권 사진은 평가일로부터 5일 안에 올려 주세요.');
  await operator.getByLabel(/^중요 공지/).check();
  // 화면을 옮겨도 쓰던 글이 남는다
  await staffGo(operator, '문의');
  await staffGo(operator, '공지');
  await until(async () => assert.equal(await operator.getByLabel('제목 (필수)').inputValue(), title));
  assert.ok(await operator.getByLabel(/^중요 공지/).isChecked());
  await operator.getByRole('button', { name: '보내기' }).click();
  const confirm = operator.getByRole('dialog', { name: /보낼까요/ });
  await confirm.getByRole('button', { name: '취소' }).click();
  assert.equal(count('notices', 'title', title), 0);
  await operator.getByRole('button', { name: '보내기' }).click();
  await confirm.getByRole('button', { name: '보내기' }).click();
  await until(async () => assert.equal(count('notices', 'title', title), 1));
  await operator.getByText(/확인 0\/\d+명/).waitFor();
  await shot(operator, 'staff-notices');

  const [context, page] = await phone();
  await signIn(page, a);
  const popup = page.getByRole('dialog', { name: title });
  await popup.waitFor();
  await shot(page, 'evaluator-popup');
  await popup.getByRole('button', { name: '나중에 보기' }).click();
  await page.getByRole('heading', { name: '중요 공지 1건' }).waitFor();
  await shot(page, 'evaluator-home');
  await page.getByRole('button', { name: /^메뉴/ }).click();
  await page.getByRole('dialog', { name: '메뉴' }).getByText('확인 전 1건').waitFor();
  await page.waitForTimeout(500);
  await shot(page, 'evaluator-menu');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: '메뉴' }).waitFor({ state: 'hidden' });

  // 오프라인에서 확인해도 바로 반영되고, 연결되면 알린다
  await context.setOffline(true);
  await menu(page, /공지사항/);
  await heading(page, '공지사항').waitFor();
  await shot(page, 'evaluator-notices');
  await page.getByRole('button', { name: new RegExp(`^확인했습니다\\s?: ${title}`) }).click();
  await page.getByText('중요 · 확인함').waitFor();
  assert.equal(sql(`select count(*) from notice_reads where user_id = '${a.id}'`), '0');
  await context.setOffline(false);
  await until(async () => assert.equal(sql(`select count(*) from notice_reads where user_id = '${a.id}'`), '1'));
  await page.setViewportSize({ width: 320, height: 640 });
  await fits(page, '공지사항 320px');
  await shot(page, 'evaluator-notices-320');
  await menu(page, '홈');
  await home(page).waitFor();
  assert.equal(await page.getByRole('heading', { name: /중요 공지/ }).count(), 0);

  await operator.reload();
  await operator.getByRole('button', { name: new RegExp(`^확인한 사람\\s?: ${title}`) }).click();
  const reads = operator.getByRole('dialog', { name: '확인한 사람' });
  await reads.getByText(new RegExp(`${a.name} · 확인 \\d`)).waitFor();
  await shot(operator, 'staff-reads');
  await reads.getByRole('button', { name: '닫기' }).click();
  await context.close();
});

test('문의: 오프라인의 글은 남아 있다가 한 번만 간다. 관리자가 답하고 평가자가 읽는다', { timeout: 180_000 }, async () => {
  const b = await addUser('talk-b');
  const [context, page] = await phone();
  await signIn(page, b);
  await home(page).waitFor();
  // 앞 시험의 중요 공지
  await page.getByRole('button', { name: '나중에 보기' }).click({ timeout: 3000 }).catch(() => {});
  await menu(page, /문의/);
  await heading(page, '문의').waitFor();
  await page.getByRole('link', { name: '새 문의 쓰기' }).click();
  await heading(page, '새 문의').waitFor();
  await context.setOffline(true);
  await page.getByLabel('제목 (필수)').fill(`중간 역 ${run}`);
  await page.getByLabel('내용 (필수)').fill('중간 역에서 내리면 어디에 적나요?');
  await until(async () => assert.equal((await outbox(page, b.db))[0]?.body, '중간 역에서 내리면 어디에 적나요?'));
  // 쓰던 글은 다시 열어도 남는다. 서비스워커가 없는 시험이라 연결해서 다시 연다.
  await context.setOffline(false);
  await page.reload();
  await heading(page, '새 문의').waitFor();
  await until(async () => assert.equal(await page.getByLabel('제목 (필수)').inputValue(), `중간 역 ${run}`));
  // 서버가 받고 응답을 잃어도 같은 ID로 다시 보내 한 건만 남는다
  let lost = 0;
  await context.route('**/api/inquiries/*', async (route) => {
    if (route.request().method() !== 'PUT' || lost) return route.fallback();
    lost++;
    await route.fetch();
    await route.abort();
  });
  await page.getByRole('button', { name: '보내기' }).click();
  await page.getByText('아직 보내지 않았습니다').waitFor();
  await shot(page, 'evaluator-inquiry-queued');
  await page.getByRole('button', { name: '지금 보내기' }).click();
  await page.getByText('아직 보내지 않았습니다').waitFor({ state: 'hidden' });
  assert.equal(lost, 1);
  assert.equal(count('inquiries', 'title', `중간 역 ${run}`), 1);

  // 보내지 않은 답장은 로그아웃 확인창에서 알린다
  await context.setOffline(true);
  await page.getByLabel('답장 (필수)').fill('덧붙입니다.');
  await page.getByRole('button', { name: '보내기' }).click();
  await page.getByText('아직 보내지 않았습니다').waitFor();
  await page.getByLabel('답장 (필수)').fill('쓰다 만 글');
  await until(async () => assert.equal((await outbox(page, b.db)).length, 2));
  await logoutButton(page).click();
  await dialog(page).getByText('글이 2건').waitFor();
  await dialog(page).getByText('되돌릴 수 없습니다').waitFor();
  await shot(page, 'evaluator-logout-unsent');
  await dialog(page).getByRole('button', { name: '취소' }).click();
  await context.setOffline(false);
  await until(async () => assert.equal(count('inquiry_messages', 'body', '덧붙입니다.'), 1));

  await operator.goto(`${APP}#list`);
  await staffGo(operator, '문의');
  await operator.getByRole('link', { name: new RegExp(`중간 역 ${run}`) }).click();
  await operator.getByRole('heading', { level: 1, name: `중간 역 ${run}` }).waitFor();
  await operator.getByLabel('답장 (필수)').fill('도중 하차역 단계에 적어 주세요.');
  await operator.getByRole('button', { name: '보내기' }).click();
  await until(async () => assert.equal(count('inquiry_messages', 'body', '도중 하차역 단계에 적어 주세요.'), 1));
  await shot(operator, 'staff-inquiry-thread');

  // 관리자가 먼저 묻기
  await operator.getByRole('link', { name: '문의 목록' }).click();
  await operator.getByRole('link', { name: '평가자에게 새로 묻기' }).click();
  await operator.getByLabel('받는 사람 (필수)').selectOption({ label: b.name });
  await operator.getByLabel('제목 (필수)').fill(`확인 부탁 ${run}`);
  await operator.getByLabel('내용 (필수)').fill('승차권 사진을 다시 올려 주세요.');
  await operator.getByRole('button', { name: '보내기' }).click();
  await until(async () => assert.equal(count('inquiries', 'title', `확인 부탁 ${run}`), 1));
  await operator.getByRole('link', { name: '문의 목록' }).click();
  await shot(operator, 'staff-inquiries');
  await operator.setViewportSize({ width: 320, height: 640 });
  await fits(operator, '관리자 문의 320px');
  await shot(operator, 'staff-inquiries-320');
  await staffGo(operator, '공지');
  await fits(operator, '관리자 공지 320px');
  await shot(operator, 'staff-notices-320');
  await operator.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole('link', { name: '문의 목록' }).click();
  await page.getByText('새 글이 왔습니다').first().waitFor();
  await until(async () => assert.equal(await page.getByText('새 글이 왔습니다').count(), 2));
  await shot(page, 'evaluator-inquiries');
  await page.getByRole('link', { name: new RegExp(`중간 역 ${run}`) }).click();
  await page.getByText('도중 하차역 단계에 적어 주세요.').waitFor();
  assert.equal(await page.getByLabel('답장 (필수)').inputValue(), '쓰다 만 글');
  await shot(page, 'evaluator-thread');
  await page.setViewportSize({ width: 320, height: 640 });
  await fits(page, '대화 320px');
  await shot(page, 'evaluator-thread-320');

  // 원격 로그아웃하면 보내지 않은 글까지 지운다
  await context.setOffline(true);
  await page.getByLabel('답장 (필수)').fill('지워질 글');
  await page.getByRole('button', { name: '보내기' }).click();
  await page.getByText('아직 보내지 않았습니다').waitFor();
  const [session] = (await api(operator, 'GET', `/users/${b.id}/sessions`)).data.sessions;
  assert.equal((await api(operator, 'POST', `/users/${b.id}/sessions/${session.id}/revoke`)).status, 200);
  await context.setOffline(false);
  await page.getByRole('heading', { name: '로그인' }).waitFor();
  await until(async () => assert.ok(!(await stores(page)).includes(b.db)));
  assert.equal(count('inquiry_messages', 'body', '지워질 글'), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('저장에 실패한 보내기: 다시 저장하면 한 번만 보내고 칸이 빈다', { timeout: 180_000 }, async () => {
  const c = await addUser('talk-c');
  const [context, page] = await phone();
  await signIn(page, c);
  await home(page).waitFor();
  await page.getByRole('button', { name: '나중에 보기' }).click({ timeout: 3000 }).catch(() => {});
  await menu(page, /문의/);
  await page.getByRole('link', { name: '새 문의 쓰기' }).click();
  const title = `저장 실패 ${run}`;
  await page.getByLabel('제목 (필수)').fill(title);
  await page.getByLabel('내용 (필수)').fill('한 번만 가야 합니다');
  await breakOutbox(page, ['add', 'put'], 'send:');
  await page.getByRole('button', { name: '보내기' }).click();
  const again = page.getByRole('button', { name: /^다시 저장/ });
  await again.waitFor();
  assert.equal(await page.getByLabel('내용 (필수)').inputValue(), '한 번만 가야 합니다');
  await mend(page);
  await again.click();
  await page.getByRole('heading', { level: 1, name: title }).waitFor();
  await until(async () => assert.equal(count('inquiries', 'title', title), 1));
  assert.equal(await page.getByLabel('답장 (필수)').inputValue(), '');

  await page.getByLabel('답장 (필수)').fill(`답장 ${run}`);
  await breakOutbox(page, ['add', 'put'], 'send:');
  await page.getByRole('button', { name: '보내기' }).click();
  await again.waitFor();
  await mend(page);
  await again.click();
  await until(async () => assert.equal(await page.getByLabel('답장 (필수)').inputValue(), ''));
  await until(async () => assert.equal(count('inquiry_messages', 'body', `답장 ${run}`), 1));
  await until(async () => assert.deepEqual(await outbox(page, c.db), []));

  await operator.goto(`${APP}#list`);
  await staffGo(operator, '공지');
  const notice = `저장 실패 공지 ${run}`;
  await operator.getByLabel('제목 (필수)').fill(notice);
  await operator.getByLabel('내용 (필수)').fill('한 번만');
  await breakOutbox(operator, ['add', 'put'], 'send:');
  await operator.getByRole('button', { name: '보내기' }).click();
  await operator.getByRole('dialog', { name: /보낼까요/ }).getByRole('button', { name: '보내기' }).click();
  const retry = operator.getByRole('button', { name: /^다시 저장/ });
  await retry.waitFor();
  await mend(operator);
  await retry.click();
  await until(async () => assert.equal(await operator.getByLabel('제목 (필수)').inputValue(), ''));
  await until(async () => assert.equal(count('notices', 'title', notice), 1));
  await context.close();
});

test('저장해 둔 글을 읽지 못하면 칸을 잠그고, 덮지 않는다', { timeout: 120_000 }, async () => {
  const d = await addUser('talk-d');
  const [context, page] = await phone();
  await signIn(page, d);
  await home(page).waitFor();
  await page.getByRole('button', { name: '나중에 보기' }).click({ timeout: 3000 }).catch(() => {});
  await menu(page, /문의/);
  await page.getByRole('link', { name: '새 문의 쓰기' }).click();
  await page.getByLabel('내용 (필수)').fill('지켜야 할 글');
  await until(async () => assert.equal((await outbox(page, d.db))[0]?.body, '지켜야 할 글'));
  await page.getByRole('link', { name: '문의 목록' }).click();
  await breakOutbox(page, ['get'], 'draft:');
  await page.getByRole('link', { name: '새 문의 쓰기' }).click();
  await page.getByText('쓰던 글을 읽지 못했습니다').waitFor();
  assert.ok(await page.getByLabel('내용 (필수)').isDisabled());
  assert.ok(await page.getByRole('button', { name: '보내기' }).isDisabled());
  await shot(page, 'evaluator-draft-unread');
  await mend(page);
  await page.getByRole('button', { name: '다시 읽기' }).click();
  await until(async () => assert.equal(await page.getByLabel('내용 (필수)').inputValue(), '지켜야 할 글'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('저장에 실패한 답장은 화면을 옮겨 다시 저장해도 쓰던 문의로 간다', { timeout: 120_000 }, async () => {
  const e = await addUser('talk-e');
  const titles = [`갑의 문의 ${run}`, `을의 문의 ${run}`];
  await operator.goto(`${APP}#list`);
  await staffGo(operator, '문의');
  for (const title of titles) {
    await operator.getByRole('link', { name: '평가자에게 새로 묻기' }).click();
    await operator.getByLabel('받는 사람 (필수)').selectOption({ label: e.name });
    await operator.getByLabel('제목 (필수)').fill(title);
    await operator.getByLabel('내용 (필수)').fill('묻습니다');
    await operator.getByRole('button', { name: '보내기' }).click();
    await until(async () => assert.equal(count('inquiries', 'title', title), 1));
    await operator.getByRole('link', { name: '문의 목록' }).click();
  }
  const open = async (title) => {
    await operator.getByRole('link', { name: new RegExp(title) }).click();
    await operator.getByRole('heading', { level: 1, name: title }).waitFor();
  };
  await open(titles[0]);
  const text = `갑에게만 ${run}`;
  await operator.getByLabel('답장 (필수)').fill(text);
  await breakOutbox(operator, ['add', 'put'], 'send:');
  await operator.getByRole('button', { name: '보내기' }).click();
  const retry = operator.getByRole('button', { name: /^다시 저장/ });
  await retry.waitFor();
  await operator.getByRole('link', { name: '문의 목록' }).click();
  await open(titles[1]);
  await mend(operator);
  await retry.click();
  await until(async () => assert.equal(count('inquiry_messages', 'body', text), 1));
  assert.equal(sql(`select q.title from inquiry_messages m join inquiries q on q.id = m.inquiry_id where m.body = '${text}'`), titles[0]);
  assert.deepEqual(errors, []);
});

test('공지 고치기·삭제·예약: 다시 확인받고, 지우면 휴대폰에서도 사라지고, 때가 되면 뜬다', { timeout: 180_000 }, async () => {
  sql('delete from notice_edits; delete from notice_reads; delete from notices');
  const f = await addUser('talk-f');
  const [context, page] = await phone();
  await signIn(page, f);
  await home(page).waitFor();
  await operator.goto(`${APP}#list`);
  await staffGo(operator, '공지');
  const send = operator.getByRole('dialog', { name: /보낼까요|발행할까요/ });
  const item = (title) => operator.getByRole('listitem').filter({ has: operator.getByRole('heading', { name: title }) });
  const popup = (title) => page.getByRole('dialog', { name: title });
  const title = `고칠 공지 ${run}`;
  await operator.getByLabel('제목 (필수)').fill(title);
  await operator.getByLabel('내용 (필수)').fill('처음 내용');
  await operator.getByRole('checkbox', { name: /중요 공지/ }).check();
  await operator.getByRole('button', { name: '보내기' }).click();
  await send.getByRole('button', { name: '보내기' }).click();
  await until(async () => assert.equal(count('notices', 'title', title), 1));
  await page.reload();
  await popup(title).getByRole('button', { name: '확인했습니다' }).click();
  await until(async () => assert.equal(sql(`select count(*) from notice_reads where user_id = '${f.id}'`), '1'));

  // 고치고 다시 확인받기
  const edited = `고친 공지 ${run}`;
  await item(title).getByRole('button', { name: /^수정/ }).click();
  const box = item(title);
  await until(async () => assert.equal(await box.getByLabel('내용 (필수)').inputValue(), '처음 내용'));
  assert.equal(await box.getByRole('checkbox', { name: /다시 확인받기/ }).isChecked(), false);
  await box.getByLabel('제목 (필수)').fill(edited);
  await box.getByRole('checkbox', { name: /다시 확인받기/ }).check();
  await shot(operator, 'staff-notice-edit');
  await box.getByRole('button', { name: '고친 내용 보내기' }).click();
  await until(async () => assert.equal(count('notices', 'title', edited), 1));
  await item(edited).getByText(/수정됨/).waitFor();
  await page.reload();
  await popup(edited).getByText('수정됨').waitFor();
  await popup(edited).getByRole('button', { name: '나중에 보기' }).click();

  // 삭제: 휴대폰에 받아 둔 것도 다음에 맞출 때 사라진다
  await context.setOffline(true);
  await item(edited).getByRole('button', { name: /^삭제/ }).click();
  await operator.getByRole('dialog', { name: '이 공지를 삭제할까요?' }).getByRole('button', { name: '삭제' }).click();
  await until(async () => assert.equal(sql(`select count(*) from notices where deleted_at is not null and title = '' and body = ''`), '1'));
  await item(edited).waitFor({ state: 'hidden' });
  await page.getByRole('heading', { name: '중요 공지 1건' }).waitFor();
  assert.ok((await cachedNotices(page, f.db)).includes(edited));
  await context.setOffline(false);
  await page.getByRole('heading', { name: /중요 공지/ }).waitFor({ state: 'hidden' });
  await until(async () => assert.equal((await cachedNotices(page, f.db)).includes(edited), false));

  // 예약: 시각 전에는 평가자에게 없고, 때가 되면 뜬다
  const later = `예약 공지 ${run}`;
  const tomorrow = new Date(Date.now() + 86_400_000 + 9 * 3_600_000).toISOString().slice(0, 16);
  await operator.getByLabel('제목 (필수)').fill(later);
  await operator.getByLabel('내용 (필수)').fill('예약한 내용');
  await operator.getByRole('checkbox', { name: /중요 공지/ }).check();
  // 읽을 수 없는 시각은 '즉시'로 보내지 않고 알린다
  await operator.getByLabel('발행 예약 (한국 시간)').fill('20261-12-25T10:30');
  await operator.getByRole('button', { name: '예약하기' }).click();
  await operator.getByText(/날짜를 읽을 수 없습니다/).waitFor();
  assert.equal(count('notices', 'title', later), 0);
  await operator.getByLabel('발행 예약 (한국 시간)').fill(tomorrow);
  await operator.getByRole('button', { name: '예약하기' }).click();
  await send.getByRole('button', { name: '예약' }).click();
  await until(async () => assert.equal(count('notices', 'title', later), 1));
  assert.equal(sql(`select to_char(publish_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') from notices where title = '${later}'`), tomorrow.replace('T', ' '));
  await item(later).getByText(/^예약 ·/).waitFor();
  await item(later).getByRole('button', { name: /^예약 취소/ }).waitFor();
  await shot(operator, 'staff-notice-scheduled');
  await operator.setViewportSize({ width: 320, height: 640 });
  await fits(operator, '관리자 공지 320px');
  await operator.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await home(page).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await popup(later).count(), 0);
  sql(`update notices set publish_at = now() where title = '${later}'`);
  await page.reload();
  await popup(later).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
