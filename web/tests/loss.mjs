// 유실 방지 확인. 빌드한 앱을 /effective-spork/ 아래에서 내주고 데스크톱 headless Chromium으로 시험한다.
// 실행: npm run test:e2e
// 확인하지 않는 것: 휴대폰의 앱 강제 종료·메모리 회수, 전원 차단, iOS Safari, 실제 한글 키보드.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { buildVersions, serve } from './serve.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'loss-'));
let server, browser;
const profiles = [];

before(async () => {
  buildVersions(tmp);
  server = await serve(join(tmp, 'v1'));
  browser = await chromium.launch();
});
after(async () => {
  for (const context of profiles) await context.close().catch(() => {});
  await browser?.close();
  await server?.stop();
  rmSync(tmp, { recursive: true, force: true });
});

/** 화면 스크립트 오류는 모든 시험에서 실패로 본다. */
const errors = [];
async function openApp(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.base}/`);
  // 사진 삭제 확인창에도 h1이 있어 보이는 것만 기다린다
  await page.locator('main h1:visible').waitFor();
  return page;
}
/** 저장 공간이 비어 있는 새 context에서 시험 하나를 돌린다. */
async function inContext(run) {
  server.setRoot(join(tmp, 'v1'));
  errors.length = 0;
  const context = await browser.newContext();
  try {
    await run(context);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
/** 디스크에 남는 프로필. 브라우저를 닫거나 죽인 뒤 다시 열 수 있다. */
async function launchProfile(dir) {
  const context = await chromium.launchPersistentContext(dir);
  profiles.push(context);
  return context;
}

const savedMark = (page) => page.locator('header').getByText(/^\s*저장됨 /);
const saved = (page) => savedMark(page).waitFor();
const start = async (page) => {
  await page.getByRole('button', { name: '새 평가 시작' }).click();
  await page.locator('#ticket\\:ticket').waitFor();
};
const stageButton = (page, name) => page.getByRole('navigation', { name: '평가 단계' }).getByRole('button', { name: new RegExp(`^${name} \\d`) });
/** 단계 목록에서 옮긴다. 옮기면 초점이 단계 제목에 온다. */
async function go(page, name) {
  await stageButton(page, name).click();
  await page.locator('main h2:focus', { hasText: name }).waitFor();
}
const home = async (page) => {
  await page.getByRole('button', { name: '처음으로' }).click();
  await page.getByRole('button', { name: '새 평가 시작' }).waitFor();
};
const rate = (page, question, label) => page.locator(`#q-during\\:${question}`).getByRole('button', { name: label, exact: true }).click();

/** IndexedDB에 실제로 남은 내용. 화면이 아니라 저장소를 직접 읽는다. */
const stored = (page) => page.evaluate(async () => {
  const request = (r) => new Promise((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))));
  const idb = await request(indexedDB.open('ktx-monitoring'));
  const all = (name) => request(idb.transaction(name).objectStore(name).getAll());
  const [evaluations, answers, photos, files] = await Promise.all(['evaluations', 'answers', 'photos', 'files'].map(all));
  idb.close();
  const hash = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return {
    evaluations: evaluations.filter((e) => !e.deleted).map((e) => e.id).sort(),
    answers: answers.map((a) => ({ evaluationId: a.evaluationId, questionId: a.questionId, value: a.value })).sort((a, b) => (a.evaluationId + a.questionId).localeCompare(b.evaluationId + b.questionId)),
    photos: await Promise.all(photos.filter((p) => !p.deleted).map(async (p) => {
      const file = files.find((f) => f.id === p.id);
      let color = null;
      if (file) {
        const bitmap = await createImageBitmap(new Blob([file.data]));
        const context = new OffscreenCanvas(1, 1).getContext('2d');
        context.drawImage(bitmap, 0, 0, 1, 1);
        color = Math.round(context.getImageData(0, 0, 1, 1).data[0] / 40);
      }
      return { evaluationId: p.evaluationId, name: p.name, color, size: p.size, sha: file ? await hash(file.data) : null };
    })).then((list) => list.sort((a, b) => a.name.localeCompare(b.name)))
  };
});
const valueOf = (data, questionId) => data.answers.filter((a) => a.questionId === questionId).map((a) => a.value);

const NOTE = '출발 전 안내 방송이 또렷했고, 승무원이 먼저 인사했습니다.\n둘째 줄: 뷁 쀍 힣 — "따옴표" & <태그> 😀';
const OPINION = '의견 없음';
const UNIFORM = { score: 4, notApplicable: false, reason: '' };

async function fillBasics(page) {
  await start(page);
  await go(page, '운행 중');
  await rate(page, 'during-inquiry', '우수');
  await page.locator('#during\\:during-note').fill(NOTE);
  await go(page, '마무리');
  await page.locator('#end\\:opinion').fill(OPINION);
  await saved(page);
}
/** 다시 연 화면과 저장소 양쪽에서 fillBasics의 내용이 그대로인지 본다. */
async function assertBasics(page, opinion = OPINION) {
  // 마지막에 고친 단계(마무리)가 열린다
  await page.locator('#end\\:opinion').waitFor();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), opinion);
  await go(page, '운행 중');
  assert.equal(await page.locator('#during\\:during-note').inputValue(), NOTE);
  assert.equal(await page.locator('#during\\:during-inquiry').getAttribute('aria-valuetext'), '우수');
  await go(page, '마무리');
  assert.equal(await page.locator('#end\\:opinion').inputValue(), opinion);
  if (opinion !== OPINION) return;
  const data = await stored(page);
  assert.equal(data.evaluations.length, 1);
  assert.equal(data.answers.length, 3);
  assert.deepEqual(valueOf(data, 'during-note'), [NOTE]);
  assert.deepEqual(valueOf(data, 'opinion'), [OPINION]);
  assert.deepEqual(valueOf(data, 'during-inquiry'), [UNIFORM]);
}

test('새로고침해도 그대로', () => inContext(async (context) => {
  const page = await openApp(context);
  await fillBasics(page);
  await page.reload();
  await assertBasics(page);
}));

test('승차권에 입력한 값이 새로고침해도 그대로', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  const field = (name) => page.locator(`#ticket\\:ticket-${name}`);
  const texts = { inspectedAt: '2026-11-14T10:00', inspector: '홍길동', from: '대전', to: '동대구', trainNumber: '0101' };
  const selects = { route: '강릉선', trainType: 'KTX-이음' };
  for (const [name, text] of Object.entries(texts)) await field(name).fill(text);
  for (const [name, option] of Object.entries(selects)) await field(name).selectOption(option);
  await page.getByLabel('예, 시발역에서 탔어요').check();
  await page.getByLabel('아니요, 중간 역에서 내렸어요').check();
  await saved(page);
  await page.reload();
  await page.locator('#ticket\\:ticket-inspectedAt').waitFor();
  for (const [name, text] of Object.entries({ ...texts, ...selects })) assert.equal(await field(name).inputValue(), text);
  assert.ok(await page.getByLabel('예, 시발역에서 탔어요').isChecked());
  assert.ok(await page.getByLabel('아니요, 중간 역에서 내렸어요').isChecked());
  assert.deepEqual(valueOf(await stored(page), 'ticket'), [{ ...texts, ...selects, boardedAtOrigin: true, alightedAtTerminus: false }]);
}));

test("'저장됨'이 보이자마자 페이지를 닫아도 그대로", () => inContext(async (context) => {
  const page = await openApp(context);
  await fillBasics(page);
  await page.close(); // beforeunload 없이 닫는다
  await assertBasics(await openApp(context));
}));

test('렌더러가 죽고 context를 닫은 뒤 같은 프로필로 다시 열어도 그대로', async () => {
  server.setRoot(join(tmp, 'v1'));
  const dir = join(tmp, 'profile-crash');
  let context = await launchProfile(dir);
  let page = await openApp(context);
  await fillBasics(page);
  const crashed = page.waitForEvent('crash');
  const session = await context.newCDPSession(page);
  session.send('Page.crash').catch(() => {}); // 죽은 렌더러는 응답하지 않는다
  await crashed;
  await context.close();
  context = await launchProfile(dir);
  await assertBasics(await openApp(context));
  await context.close();
});

/** 명령줄에 이 프로필이 있는 브라우저 프로세스(Linux). 이 시험이 띄운 것만 걸린다. */
const processesOf = (dir) => readdirSync('/proc').filter((pid) => {
  if (!/^\d+$/.test(pid)) return false;
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(dir);
  } catch {
    return false;
  }
}).map(Number);

test("'저장됨' 직후 브라우저 프로세스를 SIGKILL해도 그대로", { skip: process.platform !== 'linux' }, async () => {
  server.setRoot(join(tmp, 'v1'));
  const dir = join(tmp, 'profile-kill');
  let context = await launchProfile(dir);
  await fillBasics(await openApp(context));
  const closed = new Promise((r) => context.once('close', r));
  const pids = processesOf(dir);
  assert.ok(pids.length, '브라우저 프로세스를 찾지 못함');
  for (const pid of pids) try { process.kill(pid, 'SIGKILL'); } catch {}
  await closed;
  context = await launchProfile(dir);
  await assertBasics(await openApp(context));
  await context.close();
});

test('서버 없이 오프라인으로 다시 실행해 읽고 더 쓴 내용도 남는다', async () => {
  server.setRoot(join(tmp, 'v1'));
  const dir = join(tmp, 'profile-offline');
  let context = await launchProfile(dir);
  let page = await openApp(context);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await fillBasics(page);
  await context.close();

  await server.stop();
  try {
    const relaunch = async () => {
      context = await launchProfile(dir);
      await context.setOffline(true);
      return openApp(context);
    };
    page = await relaunch();
    await assertBasics(page);
    await page.locator('#end\\:opinion').fill('오프라인에서 고친 의견');
    await saved(page);
    await context.close();
    page = await relaunch();
    await assertBasics(page, '오프라인에서 고친 의견');
    assert.deepEqual(valueOf(await stored(page), 'opinion'), ['오프라인에서 고친 의견']);
    await context.close();
  } finally {
    await server.start();
  }
});

test('한 글자씩 친 한글 긴 글과 조합 중인 글자가 그대로', () => inContext(async (context) => {
  let page = await openApp(context);
  await start(page);
  await go(page, '운행 중');
  const long = '열차 안 온도가 적당했고 객실 통로도 깨끗했습니다. 다만 안내 방송 소리가 조금 작았습니다.\n'.repeat(20);
  await page.locator('#during\\:during-note').pressSequentially(long); // 글자마다 input 이벤트와 쓰기가 한 번씩
  // CDP로 IME 조합을 흉내 낸다. 마지막 글자는 확정하지 않은 채 닫는다.
  const cdp = await context.newCDPSession(page);
  await go(page, '마무리');
  await page.locator('#end\\:opinion').focus();
  const compose = (text) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  for (const step of ['ㅎ', '하', '한']) await compose(step);
  await cdp.send('Input.insertText', { text: '한' });
  for (const step of ['ㄱ', '그', '글']) await compose(step);
  await saved(page);
  await page.close();
  page = await openApp(context);
  assert.equal(await page.locator('#end\\:opinion').inputValue(), '한글');
  await go(page, '운행 중');
  assert.equal(await page.locator('#during\\:during-note').inputValue(), long);
  const data = await stored(page);
  assert.deepEqual(valueOf(data, 'during-note'), [long]);
  assert.deepEqual(valueOf(data, 'opinion'), ['한글']);
}));

/** 색이 서로 다른 약 2MB BMP. 앱이 JPEG로 줄여 저장해도 색으로 어느 사진인지 알 수 있다. */
function photo(i) {
  const [width, height] = [900, 750];
  const buffer = Buffer.alloc(54 + width * height * 3);
  buffer.write('BM');
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(54, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.fill(Buffer.from([200, 100, i * 40]), 54); // 파랑, 초록, 빨강
  buffer.fill(255, 54, 54 + width * 3 * 40); // 한 색뿐인 그림은 잘못 만든 압축본으로 본다
  return { name: `ticket-${i}.bmp`, mimeType: 'image/bmp', buffer };
}
const expectedPhoto = ({ name }) => ({ name: name.replace('.bmp', '.jpg'), color: Number(name.match(/\d+/)[0]) });
/** 원본 저장에 이어 줄인 사진까지 저장됐다 */
// waitForFunction은 Promise를 기다리기만 하고 다시 확인하지 않으므로 직접 되풀이한다
async function shrunk(page) {
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate(() => new Promise((resolve) => {
      indexedDB.open('ktx-monitoring').onsuccess = (e) => {
        const idb = e.target.result;
        idb.transaction('photos').objectStore('photos').getAll().onsuccess = (got) => (idb.close(), resolve(got.target.result.every((p) => !p.raw)));
      };
    }))) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('사진을 줄이지 않았다');
}
/** 저장된 바이트(sha)와 크기를 빼고 어느 사진인지만 본다 */
const which = (photos) => photos.map(({ size, sha, ...rest }) => rest);
const withoutOwner = (photos) => photos.map(({ evaluationId, ...rest }) => rest);
const previews = (page) => page.waitForFunction((n) => {
  const images = [...document.querySelectorAll('#q-end\\:ticket-photo img')];
  return images.length === n && images.every((img) => img.complete && img.naturalWidth > 0);
}, 5);

test('사진 5장이 줄인 JPEG로 저장되고, 그 바이트가 그대로 남는다 (6장을 고르면 5장까지만)', () => inContext(async (context) => {
  let page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  const files = [1, 2, 3, 4, 5, 6].map(photo);
  await page.locator('#end\\:ticket-photo').setInputFiles(files);
  await page.getByText('저장한 사진 5장').waitFor();
  await shrunk(page);
  await saved(page);
  const before = (await stored(page)).photos;
  await page.close();
  page = await openApp(context);
  await previews(page);
  assert.deepEqual((await stored(page)).photos, before);
  assert.deepEqual(which(withoutOwner(before)), files.slice(0, 5).map(expectedPhoto));
  assert.ok(before.every((p) => p.size < files[0].buffer.length / 10));
}));

test('사진은 위치정보 없이, 긴 변 2000px로 줄여 저장한다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  const jpeg = Buffer.from(await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3000, 1500);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 3000, 1500);
    context.fillStyle = '#000';
    context.fillRect(0, 0, 1500, 800);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())];
  }));
  // 시작 표시(SOI) 뒤에 가짜 위치정보가 든 EXIF 구획을 끼운다
  const exif = Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0FAKE-GPS');
  const marker = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  await page.locator('#end\\:ticket-photo').setInputFiles({ name: 'camera.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([jpeg.subarray(0, 2), marker, exif, jpeg.subarray(2)]) });
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  await saved(page);
  const kept = await page.evaluate(() => new Promise((resolve) => {
    indexedDB.open('ktx-monitoring').onsuccess = (e) => {
      const idb = e.target.result;
      idb.transaction('files').objectStore('files').getAll().onsuccess = async (got) => {
        idb.close();
        const [{ data, original }] = got.target.result;
        const { width, height } = await createImageBitmap(new Blob([data]));
        const text = (bytes) => new TextDecoder('latin1').decode(bytes);
        resolve({ width, height, text: text(data), original: text(original) });
      };
    };
  }));
  assert.deepEqual([kept.width, kept.height], [2000, 1000]);
  assert.ok(!kept.text.includes('Exif') && !kept.text.includes('FAKE-GPS'));
  // 서버가 확인하기 전에는 원본도 남는다
  assert.ok(kept.original.includes('FAKE-GPS'));
}));

test('압축이 빈 그림을 내놓으면 원본을 그대로 둔다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  // 큰 canvas에 그리기가 조용히 실패하는 휴대폰
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (this.canvas.width <= 64) return draw.apply(this, args);
    };
  });
  const file = photo(3);
  await page.locator('#end\\:ticket-photo').setInputFiles(file);
  await page.getByText('저장한 사진 1장').waitFor();
  await page.getByText('사진을 저장하고 있습니다').waitFor({ state: 'hidden' });
  await saved(page);
  const [kept] = (await stored(page)).photos;
  assert.deepEqual([kept.name, kept.size, kept.sha], [file.name, file.buffer.length, createHash('sha256').update(file.buffer).digest('hex')]);
}));

/** 해당 저장소 쓰기만 QuotaExceededError로 실패시킨다. 되돌리는 함수는 window.restoreWrites. */
const breakWrites = (page, store, method) => page.evaluate(([store, method]) => {
  const original = IDBObjectStore.prototype[method];
  IDBObjectStore.prototype[method] = function (...args) {
    if (this.name === store) throw new DOMException('test', 'QuotaExceededError');
    return original.apply(this, args);
  };
  window.restoreWrites = () => (IDBObjectStore.prototype[method] = original);
}, [store, method]);

async function assertWarning(page) {
  await page.getByRole('heading', { name: '저장하지 못했습니다', exact: true }).waitFor();
  await page.getByRole('button', { name: '저장 안 됨 · 보기' }).waitFor();
  assert.equal(await savedMark(page).count(), 0);
}

test("답 저장이 실패하면 '저장됨' 없이 경고가 남고, 다시 저장하면 남는다", () => inContext(async (context) => {
  const page = await openApp(context);
  await fillBasics(page);
  await breakWrites(page, 'answers', 'put');
  await page.locator('#end\\:opinion').fill('저장되지 않는 의견');
  await assertWarning(page);
  assert.deepEqual(valueOf(await stored(page), 'opinion'), [OPINION]);

  // 화면을 오가며 다른 쓰기(마지막 화면 기록)가 성공해도 경고와 입력은 남는다
  await home(page);
  await assertWarning(page);
  await page.getByRole('button', { name: /이어서 작성/ }).click();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), '저장되지 않는 의견');
  await assertWarning(page);

  // 닫으려 하면 묻는다
  const dialog = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  assert.equal((await dialog).type(), 'beforeunload');
  await (await dialog).dismiss();

  await page.evaluate(() => window.restoreWrites());
  await page.getByRole('button', { name: /^다시 저장/ }).click();
  await saved(page);
  await page.reload();
  await page.locator('#end\\:opinion').waitFor();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), '저장되지 않는 의견');
  assert.deepEqual(valueOf(await stored(page), 'opinion'), ['저장되지 않는 의견']);
  assert.deepEqual(valueOf(await stored(page), 'during-note'), [NOTE]);
}));

test("사진 저장이 실패하면 '저장됨' 없이 경고가 남고, 다시 저장하면 남는다", () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  await breakWrites(page, 'files', 'add');
  const file = photo(1);
  await page.locator('#end\\:ticket-photo').setInputFiles(file);
  await page.getByText('1장을 저장하지 못했습니다.').waitFor();
  await assertWarning(page);
  assert.deepEqual((await stored(page)).photos, []);
  await page.evaluate(() => window.restoreWrites());
  await page.getByRole('button', { name: /^다시 저장/ }).click();
  await saved(page);
  await page.reload();
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  assert.deepEqual(which(withoutOwner((await stored(page)).photos)), [expectedPhoto(file)]);
}));

test('작성 중에 앱이 새 버전으로 바뀌어도 초안이 그대로 (저장 구조는 같음)', () => inContext(async (context) => {
  let page = await openApp(context);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await fillBasics(page);
  const file = photo(1);
  await page.locator('#end\\:ticket-photo').setInputFiles(file);
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  await saved(page);
  const before = await stored(page);
  assert.deepEqual(which(withoutOwner(before.photos)), [expectedPhoto(file)]);

  server.setRoot(join(tmp, 'v2'));
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting);
  assert.deepEqual(await stored(page), before);
  await page.locator('#end\\:opinion').fill('새 버전 대기 중에 쓴 의견');
  await saved(page);
  const latest = await stored(page);
  await page.close();

  // 마지막 탭이 닫힌 뒤 새 버전이 활성화될 때까지 다시 연다
  for (let i = 0; ; i++) {
    page = await openApp(context);
    if ((await page.content()).includes('version: "v2"')) break;
    assert.ok(i < 20, '새 버전이 적용되지 않음');
    await page.close();
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(await page.locator('#end\\:opinion').inputValue(), '새 버전 대기 중에 쓴 의견');
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  await go(page, '운행 중');
  assert.equal(await page.locator('#during\\:during-note').inputValue(), NOTE);
  assert.deepEqual(await stored(page), latest);
}));

test('초안 두 개의 답과 사진이 섞이지 않는다', () => inContext(async (context) => {
  let page = await openApp(context);
  const drafts = [{ note: '첫째 평가의 의견', label: '미흡', file: photo(1) }, { note: '둘째 평가의 의견', label: '매우우수', file: photo(2) }];
  for (const draft of drafts) {
    await start(page);
    await go(page, '운행 중');
    await rate(page, 'during-inquiry', draft.label);
    await go(page, '마무리');
    await page.locator('#end\\:opinion').fill(draft.note);
    await page.locator('#end\\:ticket-photo').setInputFiles(draft.file);
    await page.getByText('저장한 사진 1장').waitFor();
    await shrunk(page);
    await saved(page);
    draft.id = (await stored(page)).answers.find((a) => a.value === draft.note).evaluationId;
    await home(page);
  }
  // '처음 화면'이라는 기록이 저장된 뒤에 닫아야 다시 열 때 목록이 나온다
  await page.waitForFunction(() => new Promise((resolve) => {
    indexedDB.open('ktx-monitoring').onsuccess = (e) => {
      const idb = e.target.result;
      idb.transaction('meta').objectStore('meta').get('open').onsuccess = (got) => (idb.close(), resolve(got.target.result?.value === null));
    };
  }));
  await page.close();
  page = await openApp(context);

  const data = await stored(page);
  assert.equal(data.evaluations.length, 2);
  assert.equal(data.answers.length, 4);
  assert.deepEqual(which(data.photos), drafts.map((d) => ({ evaluationId: d.id, ...expectedPhoto(d.file) })));
  for (const d of drafts) {
    const own = data.answers.filter((a) => a.evaluationId === d.id);
    assert.deepEqual(own.map((a) => a.questionId), ['during-inquiry', 'opinion']);
    assert.equal(own[1].value, d.note);
  }
  // 목록에서 번갈아 열어도 각자의 내용만 보인다 (최근에 고친 것이 먼저)
  for (const [index, d] of [[0, drafts[1]], [1, drafts[0]], [0, drafts[1]]]) {
    await page.getByRole('button', { name: /이어서 작성/ }).nth(index).click();
    await page.locator('#end\\:opinion').waitFor();
    assert.equal(await page.locator('#end\\:opinion').inputValue(), d.note);
    await page.getByText('저장한 사진 1장').waitFor();
    await shrunk(page);
    await go(page, '운행 중');
    assert.equal(await page.locator('#during\\:during-inquiry').getAttribute('aria-valuetext'), d.label);
    // 옮겨 보기만 한 것은 돌아갈 자리를 바꾸지 않는다
    await home(page);
  }
}));

test('입력 직후 바로 뒤로 가기를 해도 값이 남는다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  await page.locator('#end\\:opinion').fill(OPINION);
  await page.goBack(); // '저장됨'을 기다리지 않는다
  await page.getByRole('button', { name: /이어서 작성/ }).click();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), OPINION);
  await saved(page);
  await page.reload();
  await page.locator('#end\\:opinion').waitFor();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), OPINION);
  assert.deepEqual(valueOf(await stored(page), 'opinion'), [OPINION]);
}));

test('사진 삭제 확인창: 취소와 Esc는 남기고, 삭제하기만 지운다', () => inContext(async (context) => {
  let page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  const files = [photo(1), photo(2)];
  await page.locator('#end\\:ticket-photo').setInputFiles(files);
  await page.getByText('저장한 사진 2장').waitFor();
  await shrunk(page);
  await saved(page);
  const dialog = page.getByRole('dialog');
  const ask = async () => {
    await page.getByRole('button', { name: '삭제 사진 1' }).click();
    await dialog.waitFor();
  };
  await ask();
  await dialog.getByRole('button', { name: '취소' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await ask();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(which(withoutOwner((await stored(page)).photos)), files.map(expectedPhoto));

  await ask();
  await dialog.getByRole('button', { name: '삭제하기' }).click();
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  await saved(page);
  await page.close();
  page = await openApp(context);
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  assert.deepEqual(which(withoutOwner((await stored(page)).photos)), [expectedPhoto(files[1])]);
}));

test('짧은 글과 도중 하차역의 답이 새로고침 뒤에도 그대로, 고친 자리로 돌아온다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '운행 중');
  await page.locator('#during\\:crew-name').fill('미상');
  await page.locator('#during\\:crew-look').fill('안경, 단발');
  await go(page, '승차권 정보');
  await page.locator('#ticket\\:ticket-to').fill('대전');
  // 중간에서 탄 것만으로는 보이지 않는다
  await page.getByLabel('아니요, 중간 역에서 탔어요').check();
  assert.equal(await stageButton(page, '도중 하차역').count(), 0);
  await page.getByLabel('아니요, 중간 역에서 내렸어요').check();
  await go(page, '도중 하차역');
  assert.equal(await page.locator('main h2:visible').textContent(), '도중 하차역(대전)');
  assert.equal(await page.locator('main input[type=text]').count(), 0);
  assert.equal(await page.getByRole('button', { name: /추가|삭제/ }).count(), 0);
  await page.locator('#q-stop\\:stop-alight').getByRole('button', { name: '보통', exact: true }).click();
  await saved(page);
  await page.reload();
  await page.locator('#q-stop\\:stop-alight:focus').waitFor();
  assert.equal(await page.locator('#stop\\:stop-alight').getAttribute('aria-valuetext'), '보통');
  await go(page, '운행 중');
  assert.equal(await page.locator('#during\\:crew-name').inputValue(), '미상');
  assert.equal(await page.locator('#during\\:crew-look').inputValue(), '안경, 단발');
}));

test('숨은 단계의 답은 남고, 고친 자리가 숨으면 첫 단계로 열린다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await page.getByLabel('아니요, 중간 역에서 내렸어요').check();
  await go(page, '도중 하차역');
  await page.locator('#stop\\:stop-note').fill('내린 뒤의 의견');
  await saved(page);

  await go(page, '승차권 정보');
  await page.getByLabel('예, 종착역에서 내렸어요').check();
  await saved(page);
  assert.equal(await stageButton(page, '도중 하차역').count(), 0);
  await page.evaluate(() => new Promise((resolve) => {
    indexedDB.open('ktx-monitoring').onsuccess = (e) => {
      const tx = e.target.result.transaction('evaluations', 'readwrite');
      const store = tx.objectStore('evaluations');
      store.getAll().onsuccess = (got) => store.put({ ...got.target.result[0], lastStage: 'stop', lastQuestion: 'stop-note' });
      tx.oncomplete = () => (e.target.result.close(), resolve());
    };
  }));
  await page.reload();
  await page.locator('main h2', { hasText: '승차권 정보' }).waitFor();

  await page.getByLabel('아니요, 중간 역에서 내렸어요').check();
  await go(page, '도중 하차역');
  assert.equal(await page.locator('#stop\\:stop-note').inputValue(), '내린 뒤의 의견');
}));

test('새 평가는 첫 입력 전에는 저장하지 않고, 새로고침해도 빈 화면이 남는다', () => inContext(async (context) => {
  const page = await openApp(context);
  const stored = () => page.evaluate(() => new Promise((resolve) => {
    indexedDB.open('ktx-monitoring').onsuccess = (e) => {
      const idb = e.target.result;
      idb.transaction('evaluations').objectStore('evaluations').count().onsuccess = (got) => (idb.close(), resolve(got.target.result));
    };
  }));
  await start(page);
  await page.reload();
  await page.getByLabel(/^점검자/).waitFor();
  assert.equal(await stored(), 0);
  await home(page);
  assert.equal(await page.getByRole('button', { name: /이어서 작성/ }).count(), 0);
  await page.goForward();
  await page.getByLabel(/^점검자/).fill('가짜');
  await saved(page);
  assert.equal(await stored(), 1);
  await page.reload();
  assert.equal(await page.getByLabel(/^점검자/).inputValue(), '가짜');
  await page.getByLabel(/^출발역/).fill('대전');
  await page.getByLabel(/^도착역/).fill('동대구');
  await page.getByLabel(/^열차번호/).fill('1');
  await saved(page);
  await home(page);
  await page.getByRole('button', { name: /열차 1 · 대전 → 동대구.*이어서 작성/ }).waitFor();
}));

test('version 2로 시작한 초안의 정차역 답은 승차권 답이 없어도 그대로 보인다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  // 평가는 첫 입력과 함께 생긴다. 만든 뒤에 그 답은 지운다.
  await page.getByLabel(/^점검자/).fill('가짜');
  await saved(page);
  await home(page);
  // 지금의 초안을 version 2 앱이 남긴 모양으로 바꾼다
  await page.evaluate(() => new Promise((resolve, reject) => {
    indexedDB.open('ktx-monitoring').onsuccess = (e) => {
      const idb = e.target.result;
      const tx = idb.transaction(['surveys', 'evaluations', 'answers'], 'readwrite');
      tx.objectStore('surveys').add({ id: 'trial', version: 2, title: '저장 시험용 평가', stages: [
        { id: 'stop', name: '도중 정차역', when: 'intermediate', repeatable: true, questions: [
          { id: 'stop-name', type: 'short', label: '도중 정차역명', required: false },
          { id: 'stop-alight', type: 'rating', label: '우선하차', required: true }
        ] },
        { id: 'end', name: '마무리', when: 'always', questions: [{ id: 'opinion', type: 'long', label: '의견', required: true }] }
      ] });
      tx.objectStore('answers').clear();
      const evaluations = tx.objectStore('evaluations');
      evaluations.getAll().onsuccess = (got) => {
        const draft = got.target.result[0];
        evaluations.put({ ...draft, surveyVersion: 2, lastStage: 'stop-1', lastQuestion: 'stop-name' });
        tx.objectStore('answers').add({ evaluationId: draft.id, stageId: 'stop-1', questionId: 'stop-name', value: '대전', localRev: 1, ackedRev: 0, baseServerRev: 0, updatedAt: 1 });
      };
      tx.oncomplete = () => (idb.close(), resolve());
      tx.onabort = () => reject(tx.error);
    };
  }));
  await page.reload();
  await page.getByRole('button', { name: /이어서 작성/ }).click();
  await page.locator('#stop-1\\:stop-name').waitFor();
  assert.equal(await page.locator('#stop-1\\:stop-name').inputValue(), '대전');
  assert.equal(await page.locator('main h2:visible').textContent(), '도중 정차역');
  assert.equal(await page.getByRole('button', { name: /추가|삭제/ }).count(), 0);
}));

test('이전·다음으로 한 단계씩 옮기고, 뒤로 가기는 처음 화면으로 간다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await page.getByRole('button', { name: /^다음: 운행 중/ }).click();
  await page.locator('main h2:focus', { hasText: '운행 중' }).waitFor();
  await page.getByRole('button', { name: /^다음: 마무리/ }).click();
  await page.getByRole('button', { name: /이전: 운행 중/ }).click();
  await page.locator('main h2:focus', { hasText: '운행 중' }).waitFor();
  assert.equal(await page.locator('main h2:visible').count(), 1);
  await page.goBack();
  await page.getByRole('button', { name: '새 평가 시작' }).waitFor();
}));

test('version 1로 시작한 초안은 저장해 둔 문항 그대로 열린다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  // 평가는 첫 입력과 함께 생긴다. 만든 뒤에 그 답은 지운다.
  await page.getByLabel(/^점검자/).fill('가짜');
  await saved(page);
  await home(page);
  // 지금의 초안을 version 1 앱이 남긴 모양으로 바꾼다
  await page.evaluate(() => new Promise((resolve, reject) => {
    indexedDB.open('ktx-monitoring').onsuccess = (e) => {
      const idb = e.target.result;
      const tx = idb.transaction(['surveys', 'evaluations', 'answers'], 'readwrite');
      tx.objectStore('surveys').add({ id: 'trial', version: 1, title: '저장 시험용 평가', stages: [
        { id: 'end', name: '마무리', questions: [{ id: 'opinion', type: 'long', label: '예전 의견 문항', required: true }] }
      ] });
      tx.objectStore('answers').clear();
      const evaluations = tx.objectStore('evaluations');
      evaluations.getAll().onsuccess = (got) => {
        const draft = got.target.result[0];
        evaluations.put({ ...draft, surveyVersion: 1 });
        tx.objectStore('answers').add({ evaluationId: draft.id, stageId: 'end', questionId: 'opinion', value: '예전 의견', localRev: 1, ackedRev: 0, baseServerRev: 0, updatedAt: 1 });
      };
      tx.oncomplete = () => (idb.close(), resolve());
      tx.onabort = () => reject(tx.error);
    };
  }));
  await page.reload();
  await page.getByRole('button', { name: /이어서 작성/ }).click();
  await page.locator('#end\\:opinion').waitFor();
  assert.equal(await page.locator('#end\\:opinion').inputValue(), '예전 의견');
  assert.deepEqual(await page.locator('main h2:visible').allTextContents(), ['마무리']);
  assert.equal(await page.locator('main [role=group]').count(), 1);
  await page.getByText('예전 의견 문항').first().waitFor();
  await page.getByRole('button', { name: '검수하기' }).click();
  await page.locator('main dd', { hasText: '예전 의견' }).waitFor();
  await page.getByRole('button', { name: '검수 완료(시험판)' }).waitFor();
}));

const reviewHeading = (page) => page.locator('main h2:focus', { hasText: '검수' });
const toReview = async (page) => {
  await go(page, '마무리');
  await page.getByRole('button', { name: '검수하기' }).click();
  await reviewHeading(page).waitFor();
};

test('검수: 빠진 항목으로 가고, 뒤로 가기는 입력 화면을 거쳐 처음으로 간다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await toReview(page);
  await page.getByRole('button', { name: /고객 문의사항/ }).click();
  await page.locator('#q-during\\:during-inquiry:focus').waitFor();
  await rate(page, 'during-inquiry', '우수');
  await toReview(page);
  assert.equal(await page.getByRole('button', { name: /고객 문의사항/ }).count(), 0);

  // 새로고침해도 검수 화면, 뒤로 가면 '검수하기'
  await saved(page);
  await page.reload();
  await reviewHeading(page).waitFor();
  await page.goBack();
  await page.locator('main [data-review]:focus').waitFor();
  assert.equal(await page.locator('#during\\:during-inquiry').count(), 0);
  await go(page, '운행 중');
  assert.equal(await page.locator('#during\\:during-inquiry').getAttribute('aria-valuetext'), '우수');
  await page.goBack();
  await page.getByRole('button', { name: '새 평가 시작' }).waitFor();
}));

test('검수: 저장된 값을 보여주고, 저장에 실패한 동안에는 마칠 수 없다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  const field = (name) => page.locator(`#ticket\\:ticket-${name}`);
  for (const [name, text] of Object.entries({ inspectedAt: '2026-11-14T10:00', inspector: '홍길동', from: '서울', to: '부산', trainNumber: '800' })) await field(name).fill(text);
  await field('route').selectOption('경부선');
  await field('trainType').selectOption('KTX');
  await page.getByLabel('예, 시발역에서 탔어요').check();
  await page.getByLabel('예, 종착역에서 내렸어요').check();
  const rateAll = async (stage) => {
    await go(page, stage);
    for (const button of await page.locator('main [role=group]').getByRole('button', { name: '보통', exact: true }).all()) await button.click();
  };
  await rateAll('출발 전');
  await rateAll('운행 중');
  await page.locator('#during\\:crew-name').fill('미상');
  await page.locator('#during\\:crew-look').fill('안경');
  await rateAll('도착 후');
  await go(page, '마무리');
  await page.locator('#end\\:ticket-photo').setInputFiles(photo(1));
  await page.getByText('저장한 사진 1장').waitFor();
  await shrunk(page);
  await page.locator('#end\\:opinion').fill(OPINION);
  await saved(page);

  await breakWrites(page, 'answers', 'put');
  await page.locator('#end\\:opinion').fill('저장되지 않는 의견');
  await assertWarning(page);
  await toReview(page);
  const complete = page.getByRole('button', { name: '검수 완료(시험판)' });
  assert.ok(await complete.isDisabled());
  await page.getByText('저장하지 못한 내용이 있어 검수를 마칠 수 없습니다.').waitFor();
  await page.locator('main dd', { hasText: OPINION }).waitFor();
  assert.equal(await page.locator('main dd', { hasText: '저장되지 않는 의견' }).count(), 0);

  await page.evaluate(() => window.restoreWrites());
  await page.getByRole('button', { name: /^다시 저장/ }).click();
  await page.locator('main dd', { hasText: '저장되지 않는 의견' }).waitFor();
  await complete.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('어떤 서버로도 보내지 않습니다').waitFor();
  await dialog.getByRole('button', { name: '더 확인하기' }).click();
  await complete.click();
  await dialog.getByRole('button', { name: '검수 완료', exact: true }).click();
  await page.locator('main p:focus', { hasText: '검수를 마쳤습니다' }).waitFor();
}));

test('선택 전 슬라이더의 첫 방향키는 보통, 그다음은 한 단계씩', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '운행 중');
  const slider = page.locator('#during\\:during-inquiry');
  await slider.press('ArrowRight');
  assert.equal(await slider.getAttribute('aria-valuetext'), '보통');
  await slider.press('ArrowRight');
  assert.equal(await slider.getAttribute('aria-valuetext'), '우수');
  // 등급 버튼은 Tab 순서에 없다: 슬라이더 다음은 점검불가
  await page.keyboard.press('Tab');
  assert.ok(await page.locator('#during\\:during-inquiry-skip:focus').count());
}));

test("사진을 고르면 저장한 뒤 초점이 '저장한 사진 N장'으로 간다", () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '마무리');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '사진 고르기' }).press('Enter');
  await (await chooser).setFiles(photo(1));
  await page.locator('[id$="-count"]:focus', { hasText: '저장한 사진 1장' }).waitFor();
}));

test('검수: 저장에 실패한 필수 답은 저장하지 못함으로 표시한다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '운행 중');
  await breakWrites(page, 'answers', 'put');
  await rate(page, 'during-inquiry', '우수');
  await assertWarning(page);
  await toReview(page);
  await page.getByRole('button', { name: /고객 문의사항.*저장하지 못함/ }).waitFor();
  await page.getByText('저장하지 못한 필수 항목 1개').waitFor();
}));

test('검수에서 돌아오다 읽기에 실패하면 다시 불러올 수 있다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await toReview(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (...args) {
      if (this.name === 'evaluations') throw new DOMException('test', 'UnknownError');
      return original.apply(this, args);
    };
    window.restoreReads = () => (IDBObjectStore.prototype.get = original);
  });
  await page.goBack();
  const again = page.getByRole('button', { name: '다시 불러오기' });
  await again.waitFor();
  assert.equal(await page.getByText('불러오는 중…').count(), 0);
  await page.evaluate(() => window.restoreReads());
  await again.click();
  await page.locator('main [data-review]:focus').waitFor();
}));

/** main 위에서부터의 거리. 머리글의 저장 표시나 스크롤에는 흔들리지 않는다. */
const offset = (locator) => locator.evaluate((e) => Math.round(e.getBoundingClientRect().top - document.querySelector('main').getBoundingClientRect().top));
const sizes = [{ width: 390, text: '' }, { width: 320, text: 'xlarge' }];
async function resize(page, { width, text }) {
  await page.setViewportSize({ width, height: 700 });
  await page.evaluate((text) => (document.documentElement.dataset.text = text), text);
}

test("평가를 고르거나 점검불가를 켜도 '점검불가' 자리는 그대로 (두 번 눌러도 안전)", () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await go(page, '운행 중');
  const question = page.locator('#q-during\\:during-inquiry');
  const skip = question.getByRole('checkbox', { name: '점검불가' });
  for (const size of sizes) {
    await resize(page, size);
    if (await skip.isChecked()) await skip.click();
    const before = await offset(skip);
    for (const label of ['매우우수', '매우미흡']) {
      await question.getByRole('button', { name: label, exact: true }).click();
      assert.equal(await offset(skip), before, `${size.width}px ${label}`);
    }
    await skip.click();
    assert.equal(await offset(skip), before, `${size.width}px 점검불가`);
  }
}));

for (const size of sizes) {
  test(`승차권에 첫 글자를 쳐도 입력칸은 밀리지 않는다 (${size.width}px)`, () => inContext(async (context) => {
    const page = await openApp(context);
    // 스크롤 자리 맞춤(overflow-anchor)이 없는 브라우저처럼 본다
    await page.addStyleTag({ content: '* { overflow-anchor: none !important }' });
    await resize(page, size);
    await start(page);
    const input = page.locator('#ticket\\:ticket-inspector');
    const before = await offset(input);
    await input.pressSequentially('김');
    await page.getByRole('group', { name: '승차권 미리보기' }).waitFor();
    assert.equal(await offset(input), before);
  }));
}

test('라디오는 고르기 전에도 화살표 키로 고른다', () => inContext(async (context) => {
  const page = await openApp(context);
  await start(page);
  await page.getByRole('radio', { name: '예, 시발역에서 탔어요' }).focus();
  await page.keyboard.press('ArrowDown');
  assert.ok(await page.getByRole('radio', { name: '아니요, 중간 역에서 탔어요' }).isChecked());
}));
