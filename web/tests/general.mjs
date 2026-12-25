// 일반 설문(#111): 진짜 로그인 모드 서버와 KTX_SYNC=1 빌드.
// 실행: DATABASE_URL=… npm run test:sync. SCREENSHOTS=폴더 면 화면을 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { live } from './live.mjs';

const t = live(8780, 4780);
const { APP, run, errors, sql, until, phone, shot, api, addUser, signIn, home, logoutButton, dialog } = t;
let operator, cohort;
const people = [];
before(async () => {
  await t.setup();
  operator = t.operator.page;
  // 익명 설문은 대상이 5명 이상이어야 한다
  cohort = (await api(operator, 'POST', '/cohorts', { name: `일반 ${run}` })).data;
  await api(operator, 'POST', `/cohorts/${cohort.id}/start`);
  for (let i = 0; i < 5; i++) people.push(await addUser(`general-${i}`));
  assert.equal((await api(operator, 'POST', `/cohorts/${cohort.id}/members`, { userIds: people.map((p) => p.id) })).status, 204);
});
after(async () => {
  sql('delete from general_drafts; delete from general_responses; delete from general_anonymous; delete from general_surveys');
  await t.teardown();
});

const heading = (page, name) => page.getByRole('heading', { level: 1, name });
const fits = (page, name) => until(async () => {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${name} 넘침`);
});
const local = (page, name) => page.evaluate((name) => new Promise((resolve) => {
  indexedDB.open(name).onsuccess = (e) => {
    const idb = e.target.result;
    idb.transaction('meta').objectStore('meta').getAll().onsuccess = (got) => (idb.close(), resolve(got.target.result.filter((r) => r.key.startsWith('general:answers:')).map((r) => r.value)));
  };
}), name);
/** 화면에서 만들고 질문을 붙여 넣어 배포한다. 설문 ID를 돌려준다 */
async function publish(title, anonymous) {
  await operator.setViewportSize({ width: 1280, height: 900 });
  await operator.goto(`${APP}#surveys`);
  await operator.getByRole('link', { name: '일반 설문', exact: true }).click();
  await operator.getByLabel('새 설문 제목 (필수)').fill(title);
  await operator.getByRole('button', { name: '만들기' }).click();
  await heading(operator, '일반 설문 편집').waitFor();
  const id = operator.url().split('#general/')[1];
  if (anonymous) await operator.getByRole('radio', { name: /^익명/ }).check();
  await operator.getByRole('radio', { name: '고른 기수' }).check();
  await operator.getByRole('checkbox', { name: new RegExp(`일반 ${run}`) }).check();
  for (const [type, label] of [['short', '바라는 점'], ['scale', '만족도']]) {
    await operator.getByRole('button', { name: '여러 개 붙여넣기' }).click();
    const paste = operator.getByRole('dialog', { name: '여러 개 붙여넣기' });
    await paste.getByLabel('유형').selectOption(type);
    assert.equal(await paste.locator('option[value="photo"]').count(), 0);
    await paste.getByRole('textbox').fill(label);
    await paste.getByRole('button', { name: /^넣기/ }).click();
  }
  await shot(operator, `staff-editor-${anonymous ? 'anonymous' : 'named'}`);
  if (anonymous) {
    await operator.setViewportSize({ width: 320, height: 800 });
    await fits(operator, '편집기 320px');
    await shot(operator, 'staff-editor-320');
    await operator.setViewportSize({ width: 1280, height: 900 });
  }
  // 읽을 수 없는 시작 시각은 '지금'으로 배포되지 않고 알린다
  const opens = operator.getByLabel('시작 (선택, 한국 시간)');
  await opens.fill('20261-12-25T10:30');
  await operator.getByRole('button', { name: '배포', exact: true }).click();
  await operator.getByText(/시작 시각을 읽을 수 없습니다/).waitFor();
  assert.equal(await operator.getByRole('dialog', { name: '배포할까요?' }).count(), 0);
  await opens.fill('');
  await operator.getByRole('button', { name: '배포', exact: true }).click();
  await operator.getByRole('dialog', { name: '배포할까요?' }).getByRole('button', { name: '배포하기' }).click();
  await heading(operator, title).waitFor();
  return id;
}
async function answer(page, text, score) {
  await page.getByRole('textbox', { name: '바라는 점' }).fill(text);
  await page.getByRole('group', { name: '만족도' }).first().getByRole('radio', { name: String(score) }).check();
}
const submit = async (page) => {
  await page.getByRole('button', { name: '제출', exact: true }).click();
  await page.getByRole('dialog', { name: '제출할까요?' }).getByRole('button', { name: '제출하기' }).click();
};

test('기명: 처음 화면에서 열고, 임시 저장하고, 제출하고, 관리자가 결과를 본다', { timeout: 180_000 }, async () => {
  const title = `기명 설문 ${run}`;
  const id = await publish(title, false);
  const [context, page] = await phone();
  await signIn(page, people[0]);
  await page.getByRole('heading', { name: '답할 설문 1건' }).waitFor();
  await page.getByRole('button', { name: /^나중에 보기/ }).click({ timeout: 1000 }).catch(() => {});
  await shot(page, 'evaluator-home');
  await page.getByRole('link', { name: '설문 답하기' }).click();
  await heading(page, title).waitFor();

  // 비우고 내면 고칠 항목을 알린다
  await page.getByRole('button', { name: '제출', exact: true }).click();
  await page.getByRole('heading', { name: '고쳐야 할 항목 2개' }).waitFor();
  await answer(page, '좌석 안내', 4);
  await until(async () => assert.match(sql(`select answers::text from general_drafts where survey_id = '${id}'`), /4/));
  await shot(page, 'evaluator-answer-named');
  await page.setViewportSize({ width: 320, height: 640 });
  await fits(page, '답하기 320px');
  await shot(page, 'evaluator-answer-320');
  await page.reload();
  await until(async () => assert.equal(await page.getByRole('textbox', { name: '바라는 점' }).inputValue(), '좌석 안내'));
  await submit(page);
  await page.getByText('제출했습니다.').waitFor();
  await page.getByRole('heading', { name: '제출한 답' }).waitFor();
  assert.deepEqual(await local(page, people[0].db), []);

  await operator.getByRole('button', { name: '새로 받기' }).click();
  await operator.getByText(/응답 1 · 대상 5명/).waitFor();
  await operator.getByText(new RegExp(`${people[0].name} ·`)).click();
  await operator.getByText('좌석 안내').last().waitFor();
  await shot(operator, 'staff-results-named');
  const [download] = await Promise.all([operator.waitForEvent('download'), operator.getByRole('button', { name: '엑셀 파일 받기' }).click()]);
  assert.equal(download.suggestedFilename(), 'survey.xlsx');
  await context.close();
});

test('익명: 답은 휴대폰에만 두고, 로그아웃에서 세고, 오프라인 제출은 다시 보낸 뒤 지운다', { timeout: 180_000 }, async () => {
  const title = `익명 설문 ${run}`;
  const id = await publish(title, true);
  const [context, page] = await phone();
  await signIn(page, people[1]);
  await home(page).waitFor();
  // 푸시를 눌렀을 때 가는 주소
  await page.goto(`${APP}#surveys/${id}`);
  await heading(page, title).waitFor();
  await page.getByText(/^익명 설문 · 관리자에게 이름이 표시되지 않습니다. 쓴 글은 그대로/).waitFor();
  await answer(page, '익명의 글', 2);
  await until(async () => assert.equal((await local(page, people[1].db)).length, 1));
  await shot(page, 'evaluator-answer-anonymous');
  assert.equal(sql(`select count(*) from general_drafts where survey_id = '${id}'`), '0');

  await logoutButton(page).click();
  await dialog(page).getByText('제출하지 않은 설문 답이 있는 설문이 1건 있습니다.').waitFor();
  await dialog(page).getByRole('button', { name: '취소' }).click();

  await context.setOffline(true);
  await submit(page);
  await page.getByText(/아직 제출되지 않았습니다/).waitFor();
  assert.ok(await page.getByRole('textbox', { name: '바라는 점' }).isDisabled());
  await shot(page, 'evaluator-queued');
  await context.setOffline(false);
  await page.getByText('익명 설문은 제출한 답을 다시 보거나 고칠 수 없습니다.').waitFor();
  assert.deepEqual(await local(page, people[1].db), []);
  assert.equal(sql(`select cardinality(participants) from general_anonymous where survey_id = '${id}'`), '1');

  await operator.getByRole('button', { name: '새로 받기' }).click();
  await operator.getByText('익명 설문의 결과는 마감한 뒤에 볼 수 있습니다.').waitFor();
  // 나머지 네 사람
  for (const person of people.slice(2).concat(people[0])) {
    const [other, their] = await phone();
    await signIn(their, person);
    await their.getByText(`${person.name} · 평가자`).waitFor();
    const questions = (await api(their, 'GET', `/general-surveys/${id}`)).data.definition.stages[0].questions;
    const answers = { [questions[0].id]: '다른 글', [questions[1].id]: 5 };
    assert.equal((await api(their, 'PUT', `/general-surveys/${id}/response`, { answers, writtenAt: Date.now() })).status, 201);
    await other.close();
  }
  await operator.getByRole('button', { name: '지금 마감' }).click();
  await operator.getByRole('dialog', { name: '지금 마감할까요?' }).getByRole('button', { name: '마감하기' }).click();
  await operator.getByRole('heading', { name: '문항별 결과' }).waitFor();
  await operator.getByText('답 5개').click();
  await operator.getByText('익명의 글').waitFor();
  assert.equal(await operator.getByRole('heading', { name: '사람별 답' }).count(), 0);
  await shot(operator, 'staff-results-anonymous');
  await operator.setViewportSize({ width: 320, height: 800 });
  await fits(operator, '결과 320px');
  await shot(operator, 'staff-results-320');
  await operator.goto(`${APP}#general`);
  await operator.getByRole('heading', { level: 2, name: title }).waitFor();
  await shot(operator, 'staff-list');
  await page.goto(`${APP}#surveys`);
  await heading(page, '설문').waitFor();
  await shot(page, 'evaluator-list');
  assert.deepEqual(errors, []);
  await context.close();
});

test('쓰는 중에 대상에서 빠지면 답을 남겨 보여주고 지울 수 있다', { timeout: 120_000 }, async () => {
  const title = `빠지는 설문 ${run}`;
  const id = await publish(title, false);
  const [context, page] = await phone();
  await signIn(page, people[2]);
  await home(page).waitFor();
  await page.goto(`${APP}#surveys/${id}`);
  await heading(page, title).waitFor();
  await answer(page, '남는 답', 3);
  await until(async () => assert.equal((await local(page, people[2].db)).length, 1));
  assert.equal((await api(operator, 'DELETE', `/cohorts/${cohort.id}/members/${people[2].id}`)).status, 204);
  await submit(page);
  await page.getByText(/설문 대상에서 빠졌거나 설문이 없어져 제출하지 못했습니다/).waitFor();
  await page.getByRole('heading', { name: '제출하지 않은 답' }).waitFor();
  await page.getByText('남는 답').waitFor();
  await page.goto(`${APP}#surveys`);
  await page.getByRole('link', { name: new RegExp(title) }).click();
  await page.getByRole('button', { name: '이 휴대폰에서 지우기' }).click();
  await page.getByRole('dialog', { name: '이 답을 지울까요?' }).getByRole('button', { name: '지우기' }).click();
  await heading(page, '설문').waitFor();
  await until(async () => assert.equal(await page.getByRole('link', { name: new RegExp(title) }).count(), 0));
  assert.deepEqual(await local(page, people[2].db), []);
  await context.close();
});
