import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { survey } from '../survey/schema';
import { addPhoto, createEvaluation, db, loadAnswers, removePhoto, saveAnswer } from '../storage/db';
import { dismiss } from '../storage/status.svelte';
import { discard, save } from '../screen/writes';
import { keyed } from '../storage/keys';
import { pullOnce } from './pull';
import { requestSubmit, submitKey, type Submission } from './submit';
import { inspect, syncOnce, takeDoubt } from './sync';

// node에는 canvas가 없어 압축은 바이트를 그대로 두는 것으로 대신한다
vi.mock('../storage/encode', () => ({ encode: async (image: Blob) => new Blob([await image.arrayBuffer()], { type: 'image/jpeg' }) }));

/** 서버의 개정 번호·재전송·삭제 규칙만 흉내 낸 가짜 */
type Stored = { evaluation: any; answers: Map<string, any>; writes: Map<string, any>; photos: Map<string, any>; deletedPhotos: Set<string>; submissions: any[] };
let server: Map<string, Stored>;
let surveys: Map<string, unknown>;
const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const refuse = (status: number, code: string) => reply(status, { detail: { code } });

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function fake(url: string, init: RequestInit): Promise<Response> {
  const { pathname, searchParams } = new URL(url, 'http://x');
  const method = init.method ?? 'GET';
  const [, , root, id, child, childId, content] = pathname.split('/');
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
  if (root === 'surveys') {
    const name = `${id}/${childId}`;
    if (method === 'PUT') return surveys.set(name, body), reply(201, body);
    return reply(200, surveys.get(name));
  }
  if (!id) return reply(200, { evaluations: [...server.values()].map((s) => s.evaluation), deletedIds: [] });
  let stored = server.get(id);
  if (!child && method === 'PUT') {
    if (!surveys.has(`${body.surveyId}/${body.surveyVersion}`)) return refuse(422, 'unknown_survey');
    if (!stored) server.set(id, (stored = { evaluation: { id, ...body }, answers: new Map(), writes: new Map(), photos: new Map(), deletedPhotos: new Set(), submissions: [] }));
    else stored.evaluation = { id, ...body };
    return reply(200, stored.evaluation);
  }
  if (!stored) return refuse(404, 'unknown_evaluation');
  if (!child) return reply(200, { evaluation: stored.evaluation, answers: [...stored.answers.values()], photos: [...stored.photos.values()].map((p) => p.meta), deletedPhotoIds: [...stored.deletedPhotos] });
  if (child === 'answers') {
    const results = body.answers.map((a: any) => {
      const name = `${a.stageId}:${a.questionId}`;
      const write = `${name}:${body.deviceId}:${a.localRev}`;
      const seen = stored.writes.get(write);
      if (seen) return seen.value === JSON.stringify(a.value) ? seen.result : undefined;
      const current = stored.answers.get(name);
      const same = current && JSON.stringify(current.value) === JSON.stringify(a.value);
      const serverRev = same ? current.serverRev : (current?.serverRev ?? 0) + 1;
      stored.answers.set(name, { stageId: a.stageId, questionId: a.questionId, value: a.value, serverRev, updatedAt: a.updatedAt });
      const result = { stageId: a.stageId, questionId: a.questionId, localRev: a.localRev, serverRev, status: same ? 'unchanged' : 'applied', displaced: null };
      stored.writes.set(write, { value: JSON.stringify(a.value), result });
      return result;
    });
    return results.includes(undefined) ? refuse(409, 'local_rev_reused') : reply(200, { results });
  }
  if (child === 'photos') {
    if (content) return new Response(stored.photos.get(childId).bytes);
    if (method === 'DELETE') return stored.photos.delete(childId), stored.deletedPhotos.add(childId), reply(204);
    if (stored.deletedPhotos.has(childId)) return refuse(410, 'photo_deleted');
    const bytes = new Uint8Array(body);
    const meta = { id: childId, stageId: searchParams.get('stageId'), questionId: searchParams.get('questionId'), name: searchParams.get('name'), type: 'image/jpeg', size: bytes.length, addedAt: Number(searchParams.get('addedAt')), sha256: await sha256(bytes) };
    stored.photos.set(childId, { meta, bytes });
    return reply(201, meta);
  }
  if (!childId) return reply(200, { submissions: stored.submissions });
  const stale = body.answers.filter((a: any) => stored.writes.get(`${a.stageId}:${a.questionId}:${body.deviceId}:${a.localRev}`)?.result.serverRev !== stored.answers.get(`${a.stageId}:${a.questionId}`)?.serverRev || stored.answers.get(`${a.stageId}:${a.questionId}`)?.serverRev !== a.serverRev);
  if (stale.length) return reply(409, { detail: { code: 'revision_mismatch', answers: stale } });
  let found = stored.submissions.find((s) => s.id === childId);
  if (!found) stored.submissions.push((found = { id: childId, receivedAt: stored.submissions.length + 1, answers: body.answers.map((a: any) => stored.answers.get(`${a.stageId}:${a.questionId}`)), photos: body.photos.map((p: string) => ({ id: p })) }));
  return reply(200, found);
}

const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 7])], 'a.jpg', { type: 'image/jpeg' });
const row = async (q: string) => (await loadAnswers(id)).find((a) => a.questionId === q);
const remote = () => server.get(id)!;
/** 다른 기기가 고쳤다 */
const elsewhere = (q: string, value: unknown) => remote().answers.set(`end:${q}`, { stageId: 'end', questionId: q, value, serverRev: (remote().answers.get(`end:${q}`)?.serverRev ?? 0) + 1, updatedAt: Date.now() });
const restore = (to: Stored) => server.set(id, structuredClone(to));
const submission = async () => (await db.meta.get(submitKey(id)))?.value as Submission | undefined;
let id: string;

beforeEach(async () => {
  await db.delete();
  await db.open();
  server = new Map();
  surveys = new Map();
  vi.stubGlobal('fetch', fake);
  id = await createEvaluation(survey);
  takeDoubt();
});
afterEach(() => {
  vi.unstubAllGlobals();
  dismiss();
  db.close();
});

const send = async () => {
  await syncOnce();
  expect((await inspect()).pending).toBe(0);
};

describe('pulling server values', () => {
  it('takes a newer answer and keeps the replaced one in a notice', async () => {
    await saveAnswer(id, 'end', 'opinion', 'mine');
    await send();
    elsewhere('opinion', 'theirs');
    elsewhere('other', 'new');
    await pullOnce();
    expect(await row('opinion')).toMatchObject({ value: 'theirs', baseServerRev: 2 });
    expect(await row('other')).toMatchObject({ value: 'new' });
    expect((await inspect()).conflicts).toMatchObject([{ kind: 'pulled', value: 'theirs', mine: 'mine' }]);
    expect((await inspect()).pending).toBe(0);
  });

  it('never touches an unsent answer or its base revision', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await send();
    await saveAnswer(id, 'end', 'opinion', 'typing');
    elsewhere('opinion', 'theirs');
    await pullOnce();
    expect(await row('opinion')).toMatchObject({ value: 'typing', baseServerRev: 1, localRev: 2, ackedRev: 1 });
  });

  it('leaves an answer alone while its latest input could not be saved', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await send();
    elsewhere('opinion', 'theirs');
    const name = `answer:${JSON.stringify([id, 'end', 'opinion'])}`;
    await save(() => keyed(name, Promise.reject(new Error('full'))), 'unsaved');
    await pullOnce();
    expect((await row('opinion'))!.value).toBe('a');
    discard(name);
  });

  it('can submit answers that came from another device', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await send();
    elsewhere('opinion', 'theirs');
    await pullOnce();
    await requestSubmit(id);
    await send();
    expect((await inspect()).submissions.get(id)).toMatchObject({ state: 'done' });
  });

  it('brings an evaluation, its photos and its submission onto an empty phone', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await requestSubmit(id);
    await send();
    await db.delete();
    await db.open();
    await pullOnce();
    expect((await loadAnswers(id)).map((a) => a.value)).toEqual(['a']);
    expect(new Uint8Array((await db.files.get(photo))!.data)).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 7]));
    const snapshot = await inspect();
    expect([snapshot.pending, snapshot.submissions.get(id)?.state]).toEqual([0, 'done']);
  });

  it('keeps a photo that another device deleted, and says so', async () => {
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await send();
    remote().photos.delete(photo);
    remote().deletedPhotos.add(photo);
    await pullOnce();
    expect(await db.files.count()).toBe(1);
    expect((await inspect()).problems).toMatchObject([{ photo: true, code: 'deleted_elsewhere' }]);
  });
});

describe('after the server was restored or lost data', () => {
  it('notices a lost evaluation before anything new is typed', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await requestSubmit(id);
    await send();
    server.clear();
    await pullOnce();
    expect((await inspect()).submissions.get(id)).toMatchObject({ state: 'failed', code: 'server_lost' });
    await send();
    expect(remote().answers.get('end:opinion').value).toBe('a');
    expect(remote().photos.size).toBe(1);
  });

  it('resends what is missing even when the evaluation was silently recreated', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await send();
    remote().answers.clear();
    remote().writes.clear();
    remote().photos.clear();
    await pullOnce();
    await send();
    expect(remote().answers.get('end:opinion').value).toBe('a');
    expect(remote().photos.size).toBe(1);
  });

  it('sends the newer value on the phone again after an earlier point was restored, and can submit', async () => {
    await saveAnswer(id, 'end', 'opinion', 'old');
    await send();
    const backup = structuredClone(remote());
    await saveAnswer(id, 'end', 'opinion', 'new');
    await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await requestSubmit(id);
    await send();
    restore(backup);
    await pullOnce();
    expect(await row('opinion')).toMatchObject({ value: 'new' });
    expect((await submission())!.error).toEqual({ code: 'server_lost' });
    await requestSubmit(id);
    await send();
    expect(remote().answers.get('end:opinion').value).toBe('new');
    expect(remote().photos.size).toBe(1);
    expect((await inspect()).submissions.get(id)).toMatchObject({ state: 'done' });
  });

  it('lowers the base revision when a send finds the server behind', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await send();
    const backup = structuredClone(remote());
    for (const value of ['b', 'c']) {
      await saveAnswer(id, 'end', 'opinion', value);
      await send();
    }
    restore(backup);
    await saveAnswer(id, 'end', 'opinion', 'd');
    await send();
    expect(await row('opinion')).toMatchObject({ baseServerRev: 2 });
    expect(takeDoubt()).toBe(true);
  });

  it('sends a deletion again for a photo the server brought back', async () => {
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await send();
    const backup = structuredClone(remote());
    await removePhoto(photo);
    await send();
    restore(backup);
    await pullOnce();
    await send();
    expect(remote().photos.size).toBe(0);
  });
});
