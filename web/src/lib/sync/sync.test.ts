import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { survey } from '../survey/schema';
import { addPhoto, createEvaluation, db, loadAnswers, removePhoto, saveAnswer } from '../storage/db';
import { batches, deviceId, inspect, markSeen, photoTimeout, syncOnce, Transient, unblock } from './sync';

// node에는 canvas가 없어 압축은 바이트를 그대로 두는 것으로 대신한다
vi.mock('../storage/encode', () => ({ encode: async (image: Blob) => new Blob([await image.arrayBuffer()], { type: 'image/jpeg' }) }));

type Sent = { method: string; path: string; body: any };
let sent: Sent[] = [];
const stored = new Set<string>();
/** 요청별로 서버의 답을 바꾼다. undefined면 정상 응답. */
let override: (r: Sent) => Response | undefined | Promise<Response | undefined>;
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const refuse = (status: number, code: string) => json(status, { detail: { code } });
const applied = (a: any, extra = {}) => ({ stageId: a.stageId, questionId: a.questionId, localRev: a.localRev, serverRev: a.baseServerRev + 1, status: 'applied', displaced: null, ...extra });

function normal({ method, path, body }: Sent): Response {
  if (method === 'DELETE') return json(204);
  if (path.startsWith('/api/surveys/')) return json(201, body);
  if (path.endsWith('/answers')) return json(200, { results: body.answers.map((a: any) => applied(a)) });
  if (path.includes('/photos/')) return json(201, { id: path.split('/photos/')[1].split('?')[0], size: body.byteLength });
  const status = stored.has(path) ? 200 : 201;
  stored.add(path);
  return json(status, { id: path.split('/').at(-1) });
}

const answerPuts = () => sent.filter((s) => s.path.endsWith('/answers'));
const photoPuts = () => sent.filter((s) => s.method === 'PUT' && s.path.includes('/photos/'));
const row = async (q: string) => (await loadAnswers(id)).find((a) => a.questionId === q)!;
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 7])], 'a.jpg', { type: 'image/jpeg' });
let id: string;

beforeEach(async () => {
  await db.delete();
  await db.open();
  id = await createEvaluation(survey);
  sent = [];
  override = () => undefined;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    const request = { method: init.method!, path, body };
    sent.push(request);
    return (await override(request)) ?? normal(request);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

describe('answers', () => {
  it('sends definition, evaluation, answers in order and acks them once', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await syncOnce();
    expect(sent.map((s) => s.path)).toEqual(['/api/surveys/trial/versions/3', `/api/evaluations/${id}`, `/api/evaluations/${id}/answers`]);
    expect(sent[2].body.deviceId).toBe(await deviceId());
    expect(await row('opinion')).toMatchObject({ value: 'a', localRev: 1, ackedRev: 1, baseServerRev: 1 });
    expect((await inspect()).pending).toBe(0);
    sent = [];
    await syncOnce();
    expect(sent).toEqual([]);
  });

  it('acks only the revision it sent when the answer changes during the request', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    override = async (r) => {
      if (r.path.endsWith('/answers')) await saveAnswer(id, 'end', 'opinion', 'ab');
      return undefined;
    };
    await syncOnce();
    expect(await row('opinion')).toMatchObject({ value: 'ab', localRev: 2, ackedRev: 1 });
    expect((await inspect()).pending).toBeGreaterThan(0);
  });

  it.each([
    ['a network failure', () => Promise.reject(new TypeError('offline'))],
    ['a server error', () => refuse(500, 'x')],
    ['a login page with 200', () => new Response('<html>')],
    ['results for something else', () => json(200, { results: [] })]
  ])('keeps the row unsent after %s', async (_, reply) => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    override = (r) => (r.path.endsWith('/answers') ? reply() : undefined);
    await expect(syncOnce()).rejects.toThrow(Transient);
    expect(await row('opinion')).toMatchObject({ value: 'a', ackedRev: 0, baseServerRev: 0 });
  });

  it.each([[422, 'invalid_request'], [409, 'local_rev_reused'], [413, 'too_large']])('splits a batch on %i and sends the rest', async (status, code) => {
    for (const q of ['a', 'b', 'bad', 'c', 'd']) await saveAnswer(id, 'end', q, q);
    override = (r) => (r.path.endsWith('/answers') && r.body.answers.some((a: any) => a.questionId === 'bad') ? refuse(status, code) : undefined);
    await syncOnce();
    expect((await loadAnswers(id)).filter((a) => a.ackedRev === 0).map((a) => a.questionId)).toEqual(['bad']);
    expect(await inspect()).toMatchObject({ pending: 0, problems: [{ questionId: 'bad', code }] });
    // 그대로는 다시 보내지 않고, 고치면 다시 보낸다
    sent = [];
    await syncOnce();
    expect(sent).toEqual([]);
    await saveAnswer(id, 'end', 'bad', 'fixed');
    override = () => undefined;
    await syncOnce();
    expect((await inspect()).problems).toEqual([]);
    expect(await row('bad')).toMatchObject({ ackedRev: 2 });
  });

  it('keeps everything on the phone and reports it when the evaluation was deleted on the server', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await addPhoto(id, 'end', 'ticket-photo', jpeg());
    override = (r) => (r.path === `/api/evaluations/${id}` ? refuse(410, 'evaluation_deleted') : undefined);
    await syncOnce();
    expect(await inspect()).toMatchObject({ pending: 0, problems: [{ evaluationId: id, code: 'evaluation_deleted' }] });
    expect(await row('opinion')).toMatchObject({ value: 'a', ackedRev: 0 });
    expect([await db.files.count(), await db.evaluations.count()]).toEqual([1, 1]);
    await unblock();
    sent = [];
    await syncOnce();
    expect(sent).toEqual([]);
  });

  it('records displaced values once and does not repeat a dismissed one', async () => {
    await saveAnswer(id, 'end', 'opinion', 'mine');
    override = (r) => (r.path.endsWith('/answers') ? json(200, { results: r.body.answers.map((a: any) => applied(a, { serverRev: 2, displaced: { serverRev: 1, value: 'theirs' } })) }) : undefined);
    await syncOnce();
    const [conflict] = (await inspect()).conflicts;
    expect(conflict).toMatchObject({ kind: 'displaced', value: 'theirs' });
    await markSeen(conflict.key);
    expect((await inspect()).conflicts).toEqual([]);
  });

  it('reports a superseded answer with the value on the phone', async () => {
    await saveAnswer(id, 'end', 'opinion', 'phone');
    override = (r) => (r.path.endsWith('/answers') ? json(200, { results: r.body.answers.map((a: any) => applied(a, { status: 'superseded' })) }) : undefined);
    await syncOnce();
    expect((await inspect()).conflicts).toMatchObject([{ kind: 'superseded', value: 'phone' }]);
    expect(await row('opinion')).toMatchObject({ value: 'phone' });
  });

  it('asks for conflicts after a lost response', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    override = (r) => (r.path.endsWith('/answers') ? Promise.reject(new TypeError('lost')) : undefined);
    await expect(syncOnce()).rejects.toThrow();
    await saveAnswer(id, 'end', 'opinion', 'ab');
    const mine = await deviceId();
    override = (r) => (r.method === 'GET' ? json(200, { answers: [{ stageId: 'end', questionId: 'opinion', serverRev: 2, value: 'ab' }], conflicts: [{ stageId: 'end', questionId: 'opinion', serverRev: 2, deviceId: mine, displaced: { serverRev: 1, value: 'theirs' } }] }) : undefined);
    await syncOnce();
    expect((await inspect()).conflicts).toMatchObject([{ value: 'theirs' }]);
  });

  it('asks again when reading the conflicts failed, though nothing is left to send', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    override = (r) => (r.path.endsWith('/answers') ? Promise.reject(new TypeError('lost')) : undefined);
    await expect(syncOnce()).rejects.toThrow();
    override = (r) => (r.method === 'GET' ? refuse(500, 'x') : undefined);
    await expect(syncOnce()).rejects.toThrow();
    expect((await inspect()).pending).toBe(0);
    sent = [];
    override = (r) => (r.method === 'GET' ? json(200, { answers: [], conflicts: [] }) : undefined);
    await syncOnce();
    expect(sent.map((s) => s.method)).toEqual(['GET']);
  });

  it('says another device won when the server holds its answer after a lost response', async () => {
    await saveAnswer(id, 'end', 'opinion', 'phone');
    override = (r) => (r.path.endsWith('/answers') ? Promise.reject(new TypeError('lost')) : undefined);
    await expect(syncOnce()).rejects.toThrow();
    // 그사이 다른 기기가 덮었다. 다시 보내면 처음 결과(이 기기가 덮었다는 결과일 수도 있다)가 온다.
    override = (r) => {
      if (r.path.endsWith('/answers')) return json(200, { results: r.body.answers.map((a: any) => applied(a, { serverRev: 2, displaced: { serverRev: 1, value: 'before' } })) });
      if (r.method !== 'GET') return undefined;
      return json(200, {
        answers: [{ stageId: 'end', questionId: 'opinion', serverRev: 3, value: 'other' }],
        conflicts: [{ stageId: 'end', questionId: 'opinion', serverRev: 3, deviceId: crypto.randomUUID(), displaced: { serverRev: 2, value: 'phone' } }]
      });
    };
    await syncOnce();
    expect((await inspect()).conflicts).toMatchObject([{ kind: 'overwritten', value: 'other', mine: 'phone' }]);
    expect((await inspect()).conflicts).toHaveLength(1);
    expect(await row('opinion')).toMatchObject({ value: 'phone' });
  });

  it('gives a large photo more time', () => {
    expect(photoTimeout(10 * 1024 * 1024)).toBeGreaterThan(500_000);
  });

  it('keeps batches within the server limits', () => {
    const rows = (n: number, value: string) => Array.from({ length: n }, () => ({ value }) as any);
    expect(batches(rows(450, 'a')).map((b) => b.length)).toEqual([200, 200, 50]);
    const big = batches(rows(40, '가'.repeat(20_000)));
    expect(big.every((b) => new TextEncoder().encode(JSON.stringify(b)).length < 2 * 1024 * 1024)).toBe(true);
    expect(big.flat()).toHaveLength(40);
  });
});

describe('photos and deletions', () => {
  const original = async (photo: string) => (await db.files.get(photo))!.original;

  it('drops the original only after the server confirms the upload', async () => {
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    override = (r) => (r.path.includes('/photos/') ? refuse(503, 'x') : undefined);
    await expect(syncOnce()).rejects.toThrow(Transient);
    expect(new Uint8Array((await original(photo))!)).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 7]));
    override = () => undefined;
    await syncOnce();
    expect(await original(photo)).toBeUndefined();
    expect((await db.files.get(photo))!.data.byteLength).toBe(4);
  });

  it('compresses a photo saved before compression existed, before its first upload', async () => {
    const photo = crypto.randomUUID();
    await db.files.add({ id: photo, data: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]).buffer });
    await db.photos.add({ id: photo, evaluationId: id, stageId: 'end', questionId: 'ticket-photo', name: 'old.png', type: 'image/png', size: 5, addedAt: 1, deleted: 0 });
    await syncOnce();
    expect(photoPuts()[0].path).toContain('name=old.jpg');
    expect(await db.photos.get(photo)).toMatchObject({ clean: 1, type: 'image/jpeg' });
  });

  it('accepts that the server already holds the original of an old photo', async () => {
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    const digest = await crypto.subtle.digest('SHA-256', (await db.files.get(photo))!.data);
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    override = (r) => (r.path.includes('/photos/') ? refuse(409, 'photo_mismatch') : r.method === 'GET' ? json(200, { photos: [{ id: photo, sha256: hash }] }) : undefined);
    await syncOnce();
    expect((await inspect()).problems).toEqual([]);
    expect((await inspect()).pending).toBe(0);
  });

  it('resends identical bytes after a failure, apart from the answers', async () => {
    await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await saveAnswer(id, 'end', 'opinion', 'a');
    override = (r) => (r.path.includes('/photos/') ? refuse(503, 'x') : undefined);
    await expect(syncOnce()).rejects.toThrow(Transient);
    expect(await row('opinion')).toMatchObject({ ackedRev: 1 });
    override = () => undefined;
    await syncOnce();
    const [first, second] = photoPuts();
    expect(second.path).toBe(first.path);
    expect(new Uint8Array(second.body)).toEqual(new Uint8Array(first.body));
    expect(answerPuts()).toHaveLength(1);
    expect((await inspect()).pending).toBe(0);
  });

  it('sends a photo deletion, even for a photo that never reached the server', async () => {
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await removePhoto(photo);
    await syncOnce();
    expect(sent.at(-1)).toMatchObject({ method: 'DELETE', path: `/api/evaluations/${id}/photos/${photo}` });
    expect(photoPuts()).toEqual([]);
    expect((await inspect()).pending).toBe(0);
  });

  it('keeps a refused photo and tries again only when asked', async () => {
    await addPhoto(id, 'end', 'ticket-photo', jpeg());
    override = (r) => (r.path.includes('/photos/') ? refuse(413, 'too_large') : undefined);
    await syncOnce();
    expect((await inspect()).problems).toMatchObject([{ photo: true, code: 'too_large' }]);
    expect(await db.files.count()).toBe(1);
    await unblock();
    expect((await inspect()).pending).toBe(1);
  });

  it('still sends the deletion of a photo whose upload was refused', async () => {
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    override = (r) => (r.path.includes('/photos/') && r.method === 'PUT' ? refuse(409, 'too_many_photos') : undefined);
    await syncOnce();
    await removePhoto(photo);
    await syncOnce();
    expect(sent.at(-1)).toMatchObject({ method: 'DELETE' });
    expect((await inspect()).problems).toEqual([]);
  });

  it('sends a deleted evaluation as DELETE only', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await db.evaluations.update(id, { deleted: 1 });
    await syncOnce();
    expect(sent).toMatchObject([{ method: 'DELETE', path: `/api/evaluations/${id}` }]);
    expect((await inspect()).pending).toBe(0);
  });

  it.each(['unknown_survey', 'unknown_evaluation', 'a new 201'])('resends every answer and photo after the server lost the evaluation (%s)', async (how) => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await saveAnswer(id, 'end', 'other', 'b');
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await syncOnce();
    await saveAnswer(id, 'end', 'opinion', 'a2');
    sent = [];
    let lost = true;
    override = (r) => {
      if (!lost) return r.path === `/api/evaluations/${id}` ? json(200, { id }) : undefined;
      if (how === 'a new 201') return r.path === `/api/evaluations/${id}` ? ((lost = false), json(201, { id })) : undefined;
      const at = how === 'unknown_survey' ? r.path === `/api/evaluations/${id}` : r.path.endsWith('/answers');
      if (!at) return how === 'unknown_evaluation' && r.path === `/api/evaluations/${id}` ? json(200, { id }) : undefined;
      lost = false;
      return how === 'unknown_survey' ? refuse(422, how) : refuse(404, how);
    };
    if (how === 'a new 201') await syncOnce();
    else {
      await expect(syncOnce()).rejects.toThrow(Transient);
      expect((await inspect()).pending).toBeGreaterThanOrEqual(3);
      expect((await loadAnswers(id)).every((a) => a.ackedRev === 0 && a.baseServerRev === 0)).toBe(true);
      override = (r) => (r.method === 'GET' ? json(200, { answers: [], conflicts: [] }) : undefined);
      sent = [];
      await syncOnce();
    }
    const resent = answerPuts().at(-1)!.body.answers;
    expect(resent.map((a: any) => [a.value, a.baseServerRev]).sort()).toEqual([['a2', 0], ['b', 0]]);
    expect(photoPuts().map((p) => p.path.includes(photo))).toEqual([true]);
    expect((await inspect()).pending).toBe(0);
  });

  it('keeps one device id', async () => {
    const [a, b] = await Promise.all([deviceId(), deviceId()]);
    expect(a).toBe(b);
  });
});
