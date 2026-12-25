// 설문 편집기(#97): 만들기·붙여넣기·순서·충돌·배포·기수 지정, 그리고 평가자 화면이 지정된 배포본을 쓰는지.
// 실행: DATABASE_URL=… npm run test:sync. SCREENSHOTS=폴더 면 화면을 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { live } from './live.mjs';

const t = live(8797, 4797);
const { APP, run, errors, until, phone, shot, api, addUser, signIn, home } = t;
let operator;
before(async () => {
  await t.setup();
  operator = t.operator.page;
});
after(t.teardown);

const title = `가짜 설문 ${run}`;
const cohort = `가짜 설문기수 ${run}`;
const dialog = (page, name) => page.getByRole('dialog', { name });
const tab = (name) => operator.getByRole('tablist', { name: '평가 단계' }).getByRole('tab', { name, exact: true }).first();
const cards = () => operator.locator('#cards > li');
/** 숨긴 글자를 덧붙인 버튼 이름 */
const named = (action, name) => new RegExp(`^${action}\\s?: ${name}`);
const fits = async (page, name) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${name}: 옆으로 넘침`);

async function paste(type, text) {
  await operator.getByRole('button', { name: '여러 개 붙여넣기' }).click();
  const box = dialog(operator, '여러 개 붙여넣기');
  await box.getByLabel('유형').selectOption(type);
  await box.getByLabel(/^한 줄에/).fill(text);
  await box.getByRole('button', { name: /^넣기/ }).click();
  await box.waitFor({ state: 'hidden' });
}
const saved = () => operator.getByRole('status').filter({ hasText: /^\s*저장됨/ }).waitFor();
async function publish() {
  await operator.getByRole('button', { name: '배포', exact: true }).click();
  await dialog(operator, '배포할까요?').getByRole('button', { name: '배포하기' }).click();
}
async function assign(version) {
  const section = operator.getByRole('region', { name: '기수에 지정' });
  await section.getByLabel('기수').selectOption({ label: cohort });
  await section.getByLabel('버전').selectOption(String(version));
  await section.getByRole('button', { name: '지정', exact: true }).click();
  await dialog(operator, `${cohort}에 지정할까요?`).getByRole('button', { name: '지정하기' }).click();
  await section.getByText(`${title} 버전 ${version}`).waitFor();
}
const stage = (page, name) => page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
async function ticket(page) {
  await page.getByLabel(/^점검일시/).fill('2026-01-02T09:00');
  for (const [name, value] of [['점검자', '가짜'], ['출발역', '대전'], ['도착역', '동대구'], ['열차번호', '1']]) await page.getByLabel(new RegExp(`^${name}`)).fill(value);
  await page.getByLabel(/^점검 노선/).selectOption('경부선');
  await page.getByLabel(/^열차 종류/).selectOption('KTX');
  await page.getByLabel('아니요, 중간 역에서 탔어요').check();
  await page.getByLabel('예, 종착역에서 내렸어요').check();
}

test('편집하고 배포해 지정한 설문을 평가자가 쓰고 제출한다', { timeout: 300_000 }, async () => {
  const made = await api(operator, 'POST', '/cohorts', { name: cohort });
  await api(operator, 'POST', `/cohorts/${made.data.id}/start`);
  const person = await addUser('survey-eval');
  await api(operator, 'POST', `/cohorts/${made.data.id}/members`, { userIds: [person.id] });

  // 지정하기 전의 평가자는 앱에 담긴 설문을 쓴다
  const [context, evaluator] = await phone();
  /** 쓰기가 끝났다는 머리글. '저장 중…'일 때 새로고침하면 마지막 입력이 남지 않을 수 있다 */
  const stored = () => evaluator.locator('header').getByText(/저장됨|서버에 보관됨/).first().waitFor();
  await signIn(evaluator, person);
  await evaluator.getByText(`${person.name} · 평가자`).waitFor();
  await home(evaluator).click();
  await evaluator.getByRole('heading', { level: 1, name: '열차 서비스 모니터링 평가' }).waitFor();
  await stage(evaluator, '마무리');
  await evaluator.locator('#end\\:opinion').fill('앱에 담긴 설문의 답');
  await evaluator.getByRole('button', { name: '처음으로' }).click();

  // 빈 양식으로 만든다
  await operator.setViewportSize({ width: 1280, height: 900 });
  await operator.goto(`${APP}#surveys`);
  await operator.getByLabel('설문 제목 (필수)').fill(title);
  await operator.getByRole('button', { name: '만들기' }).click();
  await operator.getByRole('heading', { level: 1, name: '설문 편집' }).waitFor();
  const id = operator.url().split('#survey/')[1];

  // 탭 이름 바꾸기
  await tab('운행 중').click();
  await operator.getByLabel('탭 이름').fill('열차 안에서');
  // 텍스트 블록
  await operator.getByRole('button', { name: '텍스트 추가' }).click();
  await operator.getByRole('textbox', { name: '내용', exact: true }).fill('차례대로 확인해 주세요.');
  // 붙여넣기: 슬라이더 둘, 묶음 하나
  await paste('rating', '1. 객실 청결\n2. 안내 방송');
  await paste('group', '우선하차\n수신호');
  for (const [type, label] of [['short', '호차'], ['number', '승객 수'], ['date', '확인한 날'], ['time', '확인한 시각'], ['single', '혼잡도'], ['multi', '불편했던 것'], ['dropdown', '좌석'], ['scale', '추천 점수'], ['long', '하고 싶은 말']]) {
    await paste(type, label);
  }
  // 고른 카드에서 옵션을 고치고, 여러 줄을 붙여 넣는다
  for (const label of ['혼잡도', '불편했던 것', '좌석']) {
    await operator.getByRole('button', { name: `${label} 편집` }).click();
    const first = operator.getByRole('textbox', { name: '옵션 1', exact: true });
    await first.fill('하나');
    await first.press('Enter');
    await operator.getByRole('textbox', { name: '옵션 2', exact: true }).fill('둘');
    if (label !== '좌석') await operator.getByRole('checkbox', { name: '"기타" 직접 입력 넣기' }).check();
  }
  // 순서: 화살표 키와 버튼
  const count = await cards().count();
  const handle = operator.getByRole('button', { name: /^하고 싶은 말 순서 바꾸기/ });
  await handle.focus();
  await handle.press('ArrowUp');
  await until(async () => assert.match(await cards().nth(count - 2).innerText(), /하고 싶은 말/));
  await operator.getByRole('button', { name: '하고 싶은 말 편집' }).click();
  await operator.getByRole('button', { name: '하고 싶은 말 아래로 옮기기' }).click();
  await until(async () => assert.equal(await cards().nth(count - 1).locator('input').first().inputValue(), '하고 싶은 말'));
  // 끌어서 옮기기
  const dragged = operator.getByRole('button', { name: /^객실 청결 순서 바꾸기/ });
  await dragged.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 220));
  const source = await dragged.boundingBox();
  const target = await cards().nth(2).boundingBox();
  await operator.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await operator.mouse.down();
  await operator.mouse.move(source.x + source.width / 2, Math.min(target.y + target.height - 4, 800), { steps: 8 });
  await operator.screenshot({ path: `${process.env.SCREENSHOTS ?? t.tmp}/editor-drag.png` });
  await operator.mouse.up();
  await until(async () => assert.match(await cards().nth(2).innerText(), /객실 청결/));
  // 삭제와 되돌리기
  await operator.getByRole('button', { name: '안내 방송 편집' }).click();
  await operator.getByRole('button', { name: '안내 방송 삭제' }).click();
  await operator.getByRole('button', { name: '되돌리기' }).click();
  await operator.getByLabel('질문', { exact: true }).waitFor();

  // 저장하지 않고 다른 화면에 다녀와도 남는다
  await operator.getByRole('link', { name: '설문 목록' }).click();
  await operator.getByRole('heading', { level: 1, name: '설문' }).waitFor();
  await operator.getByRole('link', { name: named('편집', title) }).click();
  await operator.getByText('저장하지 않았던 수정을 다시 불러왔습니다.').waitFor();
  await tab('열차 안에서').click();
  assert.equal(await cards().count(), count);

  // 빈 질문이 있으면 저장은 되고 배포는 안 된다
  await operator.getByRole('button', { name: '질문 추가' }).click();
  await publish();
  await operator.getByRole('heading', { name: '배포할 수 없습니다 (1곳)' }).waitFor();
  await shot(operator, 'editor-publish-errors');
  await operator.getByRole('button', { name: /질문 제목이 비어 있습니다/ }).click();
  await operator.getByLabel('질문', { exact: true }).fill('마지막 확인');
  await shot(operator, 'editor-card-open');

  // 다른 곳에서 먼저 저장하면 알리고, 고른 뒤에만 덮어쓴다
  const other = (await api(operator, 'GET', `/surveys/${id}`)).data;
  assert.equal((await api(operator, 'PUT', `/surveys/${id}/draft`, { baseRev: other.rev, draft: { ...other.draft, description: '다른 사람의 설명' } })).status, 200);
  await operator.getByRole('button', { name: '저장', exact: true }).click();
  await operator.getByRole('heading', { name: '다른 곳에서 먼저 저장했습니다' }).waitFor();
  await shot(operator, 'editor-conflict');
  await operator.getByRole('button', { name: '내 수정으로 덮어쓰기' }).click();
  await dialog(operator, '내 수정으로 덮어쓸까요?').getByRole('button', { name: '덮어쓰기' }).click();
  await saved();

  await operator.getByRole('button', { name: '휴대폰 미리보기' }).click();
  await shot(operator, 'editor-preview');
  await operator.getByRole('button', { name: '미리보기 닫기' }).click();
  await publish();
  await operator.getByText('마지막 배포 버전 1').waitFor();
  await assign(1);
  await shot(operator, 'editor-desktop');
  await operator.setViewportSize({ width: 320, height: 800 });
  await until(() => fits(operator, '편집기'));
  await shot(operator, 'editor-320');
  await operator.setViewportSize({ width: 1280, height: 900 });

  // 평가자: 다시 열면 지정된 설문. 먼저 만든 평가는 그대로다
  await evaluator.reload();
  await evaluator.getByText(title).waitFor();
  await shot(evaluator, 'evaluator-home');
  // 연결이 끊겨도 담아 둔 정의로 시작한다
  await context.setOffline(true);
  await home(evaluator).click();
  await evaluator.getByRole('heading', { level: 1, name: title }).waitFor();
  await ticket(evaluator);
  await stage(evaluator, '열차 안에서');
  await evaluator.getByText('차례대로 확인해 주세요.').waitFor();
  await context.setOffline(false);

  // 비운 채 검수하면 필수 항목이 모두 나온다(장문형·안내는 아니다)
  await stage(evaluator, '마무리');
  await evaluator.getByRole('button', { name: '검수하기' }).click();
  await evaluator.getByText(/빠진 필수 항목 13개/).waitFor();
  await evaluator.getByRole('button', { name: /평가 묶음 - 수신호/ }).click();
  const group = evaluator.getByRole('group', { name: '평가 묶음 - 수신호' }).first();
  await until(async () => assert.ok(await group.evaluate((el) => el.contains(document.activeElement))));

  for (const name of ['객실 청결', '안내 방송', '평가 묶음 - 우선하차', '평가 묶음 - 수신호', '마지막 확인']) {
    await evaluator.getByRole('group', { name, exact: true }).first().getByRole('button', { name: '보통', exact: true }).click();
  }
  await evaluator.getByRole('textbox', { name: '호차' }).fill('3호차');
  // 숫자 칸에 읽을 수 없는 글자를 이어 쳐도 적은 것이 남고 잘못 적은 것으로 알린다
  const number = evaluator.getByRole('textbox', { name: '승객 수' });
  await number.fill('42');
  await number.press('End');
  await number.press('-');
  await evaluator.getByText('숫자만 적어 주세요.').waitFor();
  await stored();
  await evaluator.reload();
  await stage(evaluator, '열차 안에서');
  assert.equal(await number.inputValue(), '42-');
  await stage(evaluator, '마무리');
  await evaluator.getByRole('button', { name: '검수하기' }).click();
  await evaluator.getByRole('button', { name: /승객 수.*숫자만 적어 주세요/ }).click();
  await number.fill('42');
  await evaluator.getByText('숫자만 적어 주세요.').waitFor({ state: 'hidden' });
  await evaluator.getByRole('textbox', { name: '확인한 날' }).fill('2026-01-02');
  await evaluator.getByRole('textbox', { name: '확인한 시각' }).fill('09:30');
  await evaluator.getByRole('group', { name: '혼잡도' }).first().getByRole('radio', { name: '기타' }).check();
  // 기타를 고르고 비워 두면 잘못 적은 것
  await stage(evaluator, '마무리');
  await evaluator.getByRole('button', { name: '검수하기' }).click();
  await evaluator.getByText('잘못 적은 항목 1개').waitFor();
  await evaluator.getByRole('button', { name: /혼잡도.*'기타'를 골랐으면/ }).click();
  await evaluator.getByRole('textbox', { name: '혼잡도 기타 내용' }).fill('서서 감');
  const multi = evaluator.getByRole('group', { name: '불편했던 것' }).first();
  await multi.getByRole('checkbox', { name: '하나' }).check();
  await multi.getByRole('checkbox', { name: '둘' }).check();
  await evaluator.getByRole('combobox', { name: '좌석' }).selectOption({ label: '둘' });
  await evaluator.getByRole('group', { name: '추천 점수' }).first().getByRole('radio', { name: '4' }).check();
  await shot(evaluator, 'evaluator-stage');
  await fits(evaluator, '평가 화면');

  // 새로고침해도 답이 그대로다
  await stored();
  await evaluator.reload();
  await evaluator.getByRole('navigation', { name: '평가 단계' }).waitFor();
  await stage(evaluator, '열차 안에서');
  assert.equal(await number.inputValue(), '42');
  assert.equal(await evaluator.getByRole('textbox', { name: '혼잡도 기타 내용' }).inputValue(), '서서 감');
  assert.equal(await evaluator.getByRole('combobox', { name: '좌석' }).locator('option:checked').textContent(), '둘');

  await stage(evaluator, '마무리');
  await evaluator.getByRole('button', { name: '검수하기' }).click();
  await evaluator.getByText('필수 항목을 모두 채웠습니다.').waitFor();
  for (const text of ['42', '기타: 서서 감', '하나, 둘', '09:30', '보통']) await evaluator.getByRole('region', { name: '검수' }).getByText(text, { exact: true }).first().waitFor();
  await shot(evaluator, 'evaluator-review');
  const panel = evaluator.getByRole('region', { name: '제출', exact: true });
  await panel.getByRole('button', { name: '제출', exact: true }).click();
  await panel.getByText(/^\s*제출 완료 ·/).waitFor();

  const { evaluations } = (await api(evaluator, 'GET', '/evaluations')).data;
  const mine = evaluations.find((e) => e.surveyId === id);
  assert.equal(mine.surveyVersion, 1);
  const { submissions } = (await api(evaluator, 'GET', `/evaluations/${mine.id}/submissions`)).data;
  assert.equal(submissions[0].answers.length, 14); // 승차권 1 + 필수 문항과 묶음 항목 13. 선택인 장문형은 비움
  await until(async () => assert.ok((await api(evaluator, 'GET', '/evaluations')).data.evaluations.some((e) => e.surveyId === 'trial')));

  // 새 버전을 지정해도 만든 평가는 처음 버전이다
  await operator.getByLabel('설문 설명 (선택)').fill('두 번째 버전');
  await publish();
  await operator.getByText('마지막 배포 버전 2').waitFor();
  await assign(2);
  await evaluator.getByRole('button', { name: '입력 화면으로' }).click();
  assert.equal(await evaluator.getByText('두 번째 버전').count(), 0);
  await evaluator.getByRole('button', { name: '처음으로' }).click();
  await evaluator.reload();
  await home(evaluator).waitFor();
  await until(async () => {
    await evaluator.reload();
    // 새 버전을 받기 전에 시작했으면 옛 버전의 평가가 다시 열린다. 처음 화면으로 나와 다시 한다.
    const back = evaluator.getByRole('button', { name: '처음으로' });
    await home(evaluator).or(back).first().waitFor();
    if (await back.isVisible()) await back.click();
    await home(evaluator).click();
    await evaluator.getByText('두 번째 버전').waitFor({ timeout: 2000 });
  });

  // 배포본 복사
  await operator.goto(`${APP}#surveys`);
  await operator.getByRole('button', { name: named('복사', title) }).click();
  await operator.getByRole('heading', { level: 1, name: '설문 편집' }).waitFor();
  assert.equal(await operator.getByLabel('설문 제목').inputValue(), `${title} 사본`);
  await operator.goto(`${APP}#surveys`);
  await operator.getByRole('heading', { name: `${title} 사본` }).waitFor();
  await shot(operator, 'surveys-list');

  // 저장하지 않은 수정은 로그아웃할 때 알리고 지운다
  const drafts = () => operator.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('survey-draft:')).length);
  await operator.getByRole('link', { name: named('편집', `${title} 사본`) }).click();
  await operator.getByLabel('설문 설명 (선택)').fill('저장하지 않은 수정');
  await until(async () => assert.equal(await drafts(), 1));
  await operator.getByRole('button', { name: '로그아웃', exact: true }).click();
  const confirm = dialog(operator, '로그아웃할까요?');
  await confirm.getByText('저장하지 않은 설문 수정이 1건 있습니다.').waitFor();
  await shot(operator, 'editor-logout-confirm');
  await confirm.getByRole('button', { name: '삭제하고 로그아웃' }).click();
  await operator.getByRole('button', { name: '운영자에게 받은 코드가 있어요' }).waitFor();
  assert.equal(await drafts(), 0);
  assert.deepEqual(errors, []);
});
