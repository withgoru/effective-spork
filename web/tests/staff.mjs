// 관리자·운영자 화면(#84): 진짜 로그인 모드 서버와 KTX_SYNC=1 빌드.
// 실행: DATABASE_URL=… npm run test:sync. SCREENSHOTS=폴더 면 화면을 찍는다.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { live } from './live.mjs';

const t = live(8767, 4767);
const { APP, run, errors, sql, until, phone, shot, api, stores, addUser, signIn, cli, totp, home, fillAndReview } = t;
let operator;
before(async () => {
  await t.setup();
  operator = t.operator.page;
});
after(t.teardown);

const desktop = { viewport: { width: 1280, height: 900 } };
const heading = (page, name) => page.getByRole('heading', { level: 1, name });
const dialog = (page, name) => page.getByRole('dialog', { name });
const row = (page, text) => page.getByRole('row').filter({ hasText: text });
/** 숨긴 글자를 덧붙인 버튼 이름. 브라우저가 사이에 빈칸을 넣을 수 있다. */
const named = (action, name) => new RegExp(`^${action}\\s?: ${name}`);
/** 넓으면 가로 메뉴, 좁으면 '메뉴' 안 */
async function go(page, name) {
  const menu = page.getByRole('button', { name: '메뉴' });
  const link = page.getByRole('navigation', { name: '관리 메뉴' }).getByRole('link', { name });
  // 창 크기를 바꾼 직후에는 메뉴의 모양이 바뀌는 중일 수 있어 다시 해 본다
  await until(async () => {
    if (await menu.isVisible()) await menu.click({ timeout: 500 });
    await link.click({ timeout: 500 });
  });
  await heading(page, name).waitFor();
}
/** 320px에서도 문서가 옆으로 밀리지 않는다(표는 자기 안에서 민다) */
const fits = async (page, name) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(over, 0, `${name}: ${over}px 넘침`);
};
/** 평가 하나를 제출한다 */
async function submit(page) {
  await fillAndReview(page);
  const panel = page.getByRole('region', { name: '제출', exact: true });
  await panel.getByRole('button', { name: '제출', exact: true }).click();
  await panel.getByText(/^\s*제출 완료 ·/).waitFor();
  await page.getByRole('button', { name: '입력 화면으로' }).click();
  await page.getByRole('button', { name: '처음으로' }).click();
  await home(page).waitFor();
}

const cohort = `가짜 8기 ${run}`;
const person = { name: `가짜평가자${run}`, email: `eval-${run}@example.com` };

test('운영자: 기수·계정·검토·내보내기·원격 로그아웃·강제 보관, 관리자는 볼 수만 있는 것', { timeout: 240_000 }, async () => {
  // 320px에서 시작해 데스크톱으로
  await operator.goto(`${APP}#list`);
  await heading(operator, '평가 목록').waitFor();
  await operator.setViewportSize(desktop.viewport);

  // 기수를 만들고 운영을 시작한다
  await go(operator, '기수');
  await operator.getByLabel('이름 (필수)').fill(cohort);
  await operator.getByRole('button', { name: '만들기' }).click();
  await operator.getByRole('button', { name: named('운영 시작', cohort) }).click();
  await operator.getByRole('button', { name: named('활동 종료', cohort) }).waitFor();
  // 만들고 비운 칸은 '필수' 오류로 보이지 않고, 쓰다가 비우고 벗어나면 문장으로 알린다
  const cohortName = operator.getByLabel('이름 (필수)');
  assert.equal(await cohortName.evaluate((el) => el.matches(':user-invalid')), false);
  assert.equal(await cohortName.getAttribute('aria-invalid'), 'false');
  await cohortName.fill('가');
  await cohortName.fill('');
  await cohortName.blur();
  await operator.getByText('필수 항목입니다. 적어 주세요.').waitFor();
  assert.equal(await cohortName.getAttribute('aria-invalid'), 'true');

  // 계정 하나를 기수에 등록하고, 여러 명은 확인한 뒤에 등록한다
  await go(operator, '계정');
  const one = operator.getByRole('form', { name: '새 계정 등록' });
  await one.getByLabel('이름 (필수)').fill(person.name);
  await one.getByLabel('이메일 (필수)').fill(person.email);
  await one.getByLabel('기수').selectOption({ label: cohort });
  await one.getByRole('button', { name: '등록' }).click();
  await row(operator, person.email).getByText(cohort).waitFor();
  assert.equal(await one.locator(':user-invalid').count(), 0);
  assert.equal(await one.getByLabel('기수').locator('option:checked').textContent(), cohort);
  await operator.getByText('여러 명 한 번에 등록').click();
  await operator.getByLabel('이름과 이메일 (한 줄에 한 명)').fill(`가짜둘,two-${run}@example.com\n가짜셋,${person.email}`);
  await operator.getByRole('button', { name: '내용 확인' }).click();
  await operator.getByRole('heading', { name: '총 2명 · 등록 가능 1명 · 제외 1명' }).waitFor();
  assert.equal(await row(operator, `two-${run}@example.com`).getByRole('button', { name: /기기/ }).count(), 0);
  await operator.getByRole('button', { name: '평가자 1명 등록' }).click();
  await row(operator, `two-${run}@example.com`).getByRole('button', { name: /기기/ }).waitFor();
  await shot(operator, 'operator-accounts');

  // 화면에서 발급한 접속 코드로 평가자가 로그인해 두 건을 제출하고, 하나는 작성 중으로 둔다
  await operator.getByRole('button', { name: named('접속 코드 발급', person.name) }).click();
  const code = (await dialog(operator, `${person.name} 접속 코드`).locator('p').first().textContent()).trim();
  assert.match(code, /^\d{8}$/);
  await operator.keyboard.press('Escape');
  const [phoneContext, evaluator] = await phone();
  await evaluator.getByRole('button', { name: '운영자에게 받은 코드가 있어요' }).click();
  await evaluator.getByLabel('이메일').fill(person.email);
  await evaluator.getByLabel('접속 코드').fill(code);
  await evaluator.getByRole('button', { name: '로그인', exact: true }).click();
  await evaluator.getByText(`${person.name} · 평가자`).waitFor();
  assert.equal(await evaluator.getByRole('navigation', { name: '관리 메뉴' }).count(), 0);
  await submit(evaluator);
  await submit(evaluator);

  // 목록: 평가자로 거른다
  await go(operator, '평가 목록');
  await operator.getByRole('search').getByLabel('평가자').selectOption({ label: person.name });
  await operator.getByRole('button', { name: '조회' }).click();
  await operator.getByText('제출된 평가 2건').waitFor();
  await operator.getByRole('button', { name: '평가자', exact: true }).click();
  assert.equal(await operator.getByRole('columnheader', { name: '평가자' }).getAttribute('aria-sort'), 'ascending');
  await shot(operator, 'operator-list');

  // 상세: 확정 → 해제 → 불인정
  await operator.getByRole('link', { name: /^열기/ }).first().click();
  await heading(operator, /평가 검토: 2026-01-02/).waitFor();
  await operator.getByText('안경').waitFor();
  await until(async () => assert.ok(await operator.getByRole('img', { name: /승차권 사진/ }).evaluate((img) => img.naturalWidth > 0)));
  await operator.getByText(`지금: ${cohort}`).waitFor();
  await operator.getByRole('button', { name: '확정' }).click();
  await dialog(operator, '이 평가를 확정할까요?').getByRole('button', { name: '확정' }).click();
  await operator.getByRole('button', { name: '확정 해제' }).click();
  await dialog(operator, '확정 해제').getByLabel('해제 사유 (필수)').fill('잘못 눌렀음');
  await dialog(operator, '확정 해제').getByRole('button', { name: '해제', exact: true }).click();
  await operator.getByRole('button', { name: '불인정' }).click();
  const reject = dialog(operator, '불인정 처리');
  await reject.getByLabel('사유 구분 (필수)').selectOption('other');
  await reject.getByLabel('사유 (필수, 평가자에게 보입니다)').fill('   ');
  await reject.getByRole('button', { name: '불인정' }).click();
  await reject.waitFor(); // 공백만 적은 사유는 보내지 않는다
  await reject.getByLabel('사유 (필수, 평가자에게 보입니다)').fill('가짜 사유');
  await reject.getByRole('button', { name: '불인정' }).click();
  await operator.getByText('기타: 가짜 사유').waitFor();
  await operator.getByText('잘못 눌렀음').waitFor();
  await shot(operator, 'operator-detail');
  const rejected = operator.url().split('/').at(-1);

  // 평가자: 목록에서 어느 열차인지 알 수 있고, 불인정된 평가는 사유가 먼저 나오며 고칠 수 없다
  await evaluator.reload();
  await evaluator.getByRole('button', { name: /KTX 1 · 대전 → 동대구.*결과 보기.*불인정/ }).click();
  await evaluator.getByText('사유: 기타 – 가짜 사유').waitFor();
  await evaluator.locator('main dd', { hasText: '동대구' }).waitFor();
  assert.equal(await evaluator.locator('main').locator('input, textarea, select').count(), 0);
  await shot(evaluator, 'evaluator-rejected');
  await evaluator.getByRole('button', { name: '처음으로' }).click();
  await evaluator.getByRole('heading', { level: 1, name: '내 평가' }).waitFor();

  // 대시보드: 고른 기수의 건수, 표로 보기, 320px와 forced-colors
  await go(operator, '대시보드');
  await operator.getByLabel('기수').selectOption({ label: cohort });
  await operator.getByRole('button', { name: '보기' }).click();
  const tile = (label) => operator.locator('.tiles > div').filter({ hasText: label }).locator('dd');
  await until(async () => assert.equal(await tile('제출된 평가').textContent(), '2건'));
  assert.equal(await tile('검토 대기').textContent(), '1건');
  assert.equal(await tile('불인정').textContent(), '1건');
  assert.equal(await tile('참여한 평가자').textContent(), '1명');
  await operator.getByRole('heading', { name: '세는 법' }).waitFor();
  await operator.getByText('표로 보기: 평가자별 평가 건수').click();
  await row(operator, person.name).getByRole('cell', { name: '2건' }).waitFor();
  await shot(operator, 'dashboard');
  await operator.setViewportSize({ width: 320, height: 700 });
  await operator.emulateMedia({ forcedColors: 'active' });
  await until(() => fits(operator, '대시보드'));
  await shot(operator, '320-forced-dashboard');
  await operator.emulateMedia({ forcedColors: 'none' });
  await operator.setViewportSize(desktop.viewport);

  // 내보내기: 거른 조건으로 엑셀 파일
  await go(operator, '내보내기');
  await operator.getByLabel('평가자').selectOption({ label: person.name });
  await operator.getByLabel('상태').selectOption('rejected');
  await operator.getByRole('checkbox', { name: '승무원 성명·인상착의 포함' }).check();
  const [request, file] = await Promise.all([
    operator.waitForRequest((r) => r.url().includes('/api/review/export')),
    operator.waitForEvent('download'),
    operator.getByRole('button', { name: '엑셀 파일 받기' }).click()
  ]);
  assert.match(request.url(), /status=rejected/);
  assert.match(request.url(), /includeCrew=true/);
  assert.equal(file.suggestedFilename(), 'evaluations.xlsx');
  assert.equal(readFileSync(await file.path()).subarray(0, 2).toString(), 'PK');
  await shot(operator, 'operator-export');

  // 관리자: 이메일은 보이지만 운영자 전용 일은 없다
  const adminEmail = `admin-${run}@example.com`;
  assert.equal((await api(operator, 'POST', '/users', { users: [{ name: `가짜관리자${run}`, email: adminEmail, role: 'admin' }] })).status, 201);
  const uri = cli(`totp ${adminEmail}`).match(/otpauth:\S+/)[0];
  const [adminContext, admin] = await phone(desktop);
  const adminUser = (await api(operator, 'GET', '/users')).data.users.find((u) => u.email === adminEmail);
  await signIn(admin, adminUser);
  await admin.getByLabel('인증 앱의 6자리').fill(totp(uri));
  await admin.getByRole('button', { name: '로그인', exact: true }).click();
  await heading(admin, '평가 목록').waitFor();
  await admin.getByText(`가짜관리자${run} · 관리자`).waitFor();
  await go(admin, '계정');
  await row(admin, person.email).waitFor();
  assert.equal(await admin.getByRole('button', { name: /접속 코드|기기|등록/ }).count(), 0);
  assert.equal(await admin.getByText('운영자 전용').count(), 0);
  await shot(admin, 'admin-accounts');
  await admin.goto(`${APP}#detail/${rejected}`);
  await admin.getByText('해제는 운영자만 할 수 있습니다').waitFor();
  assert.equal(await admin.getByRole('button', { name: /해제/ }).count(), 0);
  await go(admin, '기수');
  await admin.getByRole('button', { name: named('활동 종료', cohort) }).click();
  const blocked = dialog(admin, `${cohort}에 끝나지 않은 평가가 있습니다`);
  await blocked.getByText('확정·불인정하지 않은 평가 1건').waitFor();
  await blocked.getByText('운영자에게 강제 보관을 요청하세요').waitFor();
  assert.equal(await blocked.getByRole('button', { name: /강제 보관|종료/ }).count(), 0);
  await shot(admin, 'admin-cohort-unresolved');
  await blocked.getByRole('button', { name: '닫기' }).click();
  await admin.getByRole('button', { name: '로그아웃', exact: true }).click();
  await dialog(admin, '로그아웃할까요?').getByRole('button', { name: '로그아웃', exact: true }).click();
  await admin.getByRole('heading', { name: '로그인' }).waitFor();
  await adminContext.close();

  // 320px: 화면마다 넘치지 않고, 밝기 전환이 머리글에 있다
  await operator.setViewportSize({ width: 320, height: 700 });
  await operator.getByRole('button', { name: '어둡게' }).click();
  for (const name of ['평가 목록', '내보내기', '기수', '계정']) {
    await go(operator, name);
    await operator.locator('main .rule, main table').first().waitFor();
    await fits(operator, name);
    await shot(operator, `320-dark-${name}`);
  }
  await operator.goto(`${APP}#detail/${rejected}`);
  await operator.getByText('가짜 사유').waitFor();
  await fits(operator, '상세');
  await shot(operator, '320-dark-detail');
  await operator.getByRole('button', { name: '밝게' }).click();
  await operator.setViewportSize(desktop.viewport);

  // 원격 로그아웃: 경고를 읽고, 취소가 기본이다
  await go(operator, '계정');
  await operator.getByRole('button', { name: named('기기', person.name) }).click();
  const devices = dialog(operator, `${person.name}의 기기`);
  await devices.getByRole('button', { name: /^원격 로그아웃/ }).click();
  const warn = operator.getByRole('dialog', { name: /에서 로그아웃할까요/ });
  await warn.getByText('보내지 않은 것까지 모두 삭제되며 되돌릴 수 없습니다').waitFor();
  assert.equal(await operator.evaluate(() => document.activeElement.textContent.trim()), '취소');
  await shot(operator, 'operator-revoke-confirm');
  await warn.getByRole('button', { name: '삭제하고 로그아웃' }).click();
  await devices.getByText(/로그아웃 요청함|로그아웃하고 지움/).waitFor();
  // 창이 열린 채 한 말은 창 안에서 읽힌다
  await devices.getByRole('status').filter({ hasText: '로그아웃을 요청했습니다' }).waitFor();
  await devices.getByRole('button', { name: '닫기' }).click();
  await evaluator.reload();
  await evaluator.getByRole('heading', { name: '로그인' }).waitFor();
  await until(async () => assert.ok(!(await stores(evaluator)).some((n) => n.startsWith('ktx'))));
  await phoneContext.close();

  // 비활성화는 확인받고(취소가 기본) 다시 활성화는 바로 한다. 운영자 계정에는 버튼이 없다.
  const active = () => sql(`select active from users where email = '${person.email}'`);
  const off = operator.getByRole('button', { name: named('비활성화', person.name) });
  const on = operator.getByRole('button', { name: named('활성화', person.name) });
  await off.click();
  const ask = dialog(operator, `${person.name} 계정을 비활성화할까요?`);
  await ask.getByText('휴대폰의 내용은 지워지지 않으며').waitFor();
  assert.equal(await operator.evaluate(() => document.activeElement.textContent.trim()), '취소');
  await shot(operator, 'operator-deactivate-confirm');
  await operator.keyboard.press('Enter');
  await ask.waitFor({ state: 'hidden' });
  assert.equal(active(), 't');
  await off.click();
  await ask.getByRole('button', { name: '비활성화', exact: true }).click();
  await on.waitFor();
  await row(operator, person.email).getByRole('cell', { name: '비활성', exact: true }).waitFor();
  assert.equal(active(), 'f');
  await on.click();
  await off.waitFor();
  assert.equal(active(), 't');
  assert.equal(await row(operator, '가짜운영자').getByRole('button', { name: /활성화/ }).count(), 0);

  // 확인 버튼에서 Enter를 빠르게 두 번 누르면 닫힘 알림보다 먼저 다시 열려고 한다. 그래도 확인한 것이다.
  await off.click();
  await ask.waitFor();
  await off.evaluate((opener) => {
    document.querySelector('dialog[open] button[value="ok"]').click();
    opener.click();
  });
  await on.waitFor();
  await ask.waitFor({ state: 'hidden' });
  assert.equal(active(), 'f');
  await on.click();
  await off.waitFor();

  // 운영자만 강제 보관한다
  await go(operator, '기수');
  await operator.getByRole('button', { name: named('활동 종료', cohort) }).click();
  const force = dialog(operator, `${cohort}에 끝나지 않은 평가가 있습니다`);
  await shot(operator, 'operator-cohort-force');
  await force.getByRole('button', { name: '강제 보관 (운영자)' }).click();
  await operator.getByText('종료 (강제 보관)').waitFor();
  assert.equal(sql(`select active from users where email = '${person.email}'`), 'f');

  // 기수를 정하지 못한 평가에 기수를 정한다
  const next = await addUser('n');
  const [context, page] = await phone();
  await signIn(page, next);
  await submit(page);
  const second = `가짜 9기 ${run}`;
  const made = (await api(operator, 'POST', '/cohorts', { name: second })).data;
  await operator.reload();
  await operator.getByText(/^구성원 \d+명/).first().waitFor();
  const section = operator.getByRole('listitem').filter({ hasText: second });
  await section.locator('summary').click();
  await section.getByLabel('넣을 평가자').selectOption({ label: `${next.name} (${next.email})` });
  await section.getByRole('button', { name: '넣기' }).click();
  await section.getByRole('button', { name: named('빼기', next.name) }).waitFor();
  const [{ id, cohortId }] = (await api(operator, 'GET', `/review/evaluations?ownerId=${next.id}`)).data.evaluations;
  assert.equal(cohortId, null);
  await operator.goto(`${APP}#detail/${id}`);
  await operator.getByText('지금: 미지정').waitFor();
  await operator.getByLabel('기수 지정 (평가자가 속한 기수)').selectOption(made.id);
  await operator.getByRole('button', { name: '지정' }).click();
  await operator.getByText(`지금: ${second}`).waitFor();
  await context.close();

  // 평가 작성 화면은 평가자와 같고, 관리 메뉴로 돌아온다
  await go(operator, '계정');
  await operator.getByRole('navigation', { name: '관리 메뉴' }).getByRole('link', { name: '평가 작성' }).click();
  await operator.getByRole('button', { name: '처음으로' }).or(home(operator)).first().waitFor();
  // 데스크톱에서는 펼친 메뉴가 화면을 옮겨 다녀도 유지된다
  await until(async () => assert.equal(await operator.getByRole('button', { name: '메뉴' }).isVisible(), false));
  await shot(operator, 'operator-write');

  // 평가를 연 채 메뉴로 다녀와도 '처음으로'는 평가 작성의 첫 화면이고, 메뉴는 계속 듣는다
  const menu = operator.getByRole('navigation', { name: '관리 메뉴' });
  const write = () => menu.getByRole('link', { name: '평가 작성' }).click();
  const back = operator.getByRole('button', { name: '처음으로' });
  if (await back.isVisible()) await back.click();
  await home(operator).click();
  await back.waitFor();
  await go(operator, '기수');
  await write();
  await back.click();
  await home(operator).waitFor();
  assert.equal(new URL(operator.url()).hash, '#write');
  await go(operator, '기수');
  await write();
  await home(operator).click();
  await back.waitFor();
  await go(operator, '계정');
  await operator.goBack();
  await heading(operator, '기수').waitFor({ state: 'hidden' });
  await back.waitFor();
  await back.click();
  await home(operator).waitFor();

  // 320px '아주 크게'에서도 역할 이름표가 버튼에 가려지지 않는다
  await operator.setViewportSize({ width: 320, height: 700 });
  await go(operator, '계정');
  await operator.evaluate(() => (document.documentElement.dataset.text = 'xlarge'));
  await until(async () => assert.ok(await operator.locator('.admin-chip').evaluate((chip) => {
    const { x, y, width, height } = chip.getBoundingClientRect();
    return [2, width / 2, width - 2].every((dx) => document.elementFromPoint(x + dx, y + height / 2) === chip);
  })));
  await fits(operator, '아주 크게');
  await shot(operator, '320-xlarge-header');
  assert.deepEqual(errors, []);
});
