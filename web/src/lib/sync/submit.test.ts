import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { survey, type Survey } from '../survey/schema';
import { addPhoto, createEvaluation, db, removePhoto, saveAnswer, type Answer, type Photo } from '../storage/db';
import { inspect, syncOnce, Transient } from './sync';
import { contentOf, requestSubmit } from './submit';

// node에는 canvas가 없어 압축은 바이트를 그대로 두는 것으로 대신한다
vi.mock('../storage/encode', () => ({ encode: async (image: Blob) => new Blob([await image.arrayBuffer()], { type: 'image/jpeg' }) }));

type Sent = { method: string; path: string; body: any };
let sent: Sent[] = [];
let override: (r: Sent) => Response | undefined | Promise<Response | undefined>;
let created: boolean;
let id: string;
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

function normal({ method, path, body }: Sent): Response {
  if (method === 'DELETE') return json(204);
  if (path.startsWith('/api/surveys/')) return json(201, body);
  if (path.endsWith('/answers'))
    return json(200, { results: body.answers.map((a: any) => ({ ...a, serverRev: a.baseServerRev + 1, status: 'applied', displaced: null })) });
  if (path.includes('/submissions/')) return json(201, { id: path.split('/').at(-1), receivedAt: 1000 });
  if (path.includes('/photos/')) return json(201, { id: path.split('/photos/')[1].split('?')[0], size: body.byteLength });
  const status = created ? 200 : 201;
  created = true;
  return json(status, { id: path.split('/').at(-1) });
}

const submits = () => sent.filter((s) => s.path.includes('/submissions/'));
const status = async () => (await inspect()).submissions.get(id);
const offline = () => Promise.reject(new TypeError('offline'));
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 7])], 'a.jpg', { type: 'image/jpeg' });

beforeEach(async () => {
  await db.delete();
  await db.open();
  id = await createEvaluation(survey);
  sent = [];
  created = false;
  override = () => undefined;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const request = { method: init.method!, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body };
    sent.push(request);
    return (await override(request)) ?? normal(request);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

describe('submit', () => {
  it('waits offline, then sends after answers and photos, and says done only when confirmed', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    override = offline;
    await requestSubmit(id);
    await expect(syncOnce()).rejects.toThrow(Transient);
    expect(submits()).toEqual([]);
    expect(await status()).toMatchObject({ state: 'queued' });

    override = () => undefined;
    sent = [];
    await syncOnce();
    expect(sent.at(-1)!.body).toMatchObject({ answers: [{ stageId: 'end', questionId: 'opinion', serverRev: 1, localRev: 1 }], photos: [photo] });
    expect(await status()).toEqual({ state: 'done', receivedAt: 1000 });
    expect((await inspect()).pending).toBe(0);

    await saveAnswer(id, 'end', 'opinion', 'b');
    expect(await status()).toMatchObject({ state: 'changed', receivedAt: 1000 });
    await saveAnswer(id, 'end', 'opinion', 'a');
    expect(await status()).toMatchObject({ state: 'done' });
  });

  it('retries the same request after a lost response, even when edited since', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await requestSubmit(id);
    override = (r) => (r.path.includes('/submissions/') ? offline() : undefined);
    await expect(syncOnce()).rejects.toThrow(Transient);
    expect(await status()).toMatchObject({ state: 'queued' });
    await saveAnswer(id, 'end', 'opinion', 'b');
    const first = submits()[0];
    override = () => undefined;
    sent = [];
    await syncOnce();
    expect(submits()).toEqual([first]);
    expect(await status()).toMatchObject({ state: 'changed' });
  });

  it('does not send content edited before the first attempt', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    const photo = await addPhoto(id, 'end', 'ticket-photo', jpeg());
    await requestSubmit(id);
    await removePhoto(photo);
    expect(await status()).toMatchObject({ state: 'failed', code: 'changed' });
    await syncOnce();
    expect(submits()).toEqual([]);
    expect(await status()).toMatchObject({ state: 'failed', code: 'changed' });
    await requestSubmit(id);
    await syncOnce();
    expect(await status()).toMatchObject({ state: 'done' });
  });

  it('waits while an answer is rejected', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await requestSubmit(id);
    override = (r) => (r.path.endsWith('/answers') ? json(422, { detail: { code: 'invalid_request' } }) : undefined);
    await syncOnce();
    expect(submits()).toEqual([]);
    expect(await status()).toMatchObject({ state: 'queued', blocked: true });
    expect((await inspect()).pending).toBe(0);
  });

  it('reports a mismatch and re-asserts the phone answer on the next submit', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await requestSubmit(id);
    const slots = [{ stageId: 'end', questionId: 'opinion' }];
    override = (r) => (r.path.includes('/submissions/') ? json(409, { detail: { code: 'revision_mismatch', answers: slots } }) : undefined);
    await syncOnce();
    expect(await status()).toMatchObject({ state: 'failed', code: 'revision_mismatch', slots });
    override = () => undefined;
    sent = [];
    await requestSubmit(id);
    await syncOnce();
    expect(sent.find((s) => s.path.endsWith('/answers'))!.body.answers).toMatchObject([{ value: 'a', localRev: 2 }]);
    expect(await status()).toMatchObject({ state: 'done' });
  });

  it('does not stay done when the server lost the evaluation', async () => {
    await saveAnswer(id, 'end', 'opinion', 'a');
    await requestSubmit(id);
    await syncOnce();
    created = false;
    await saveAnswer(id, 'end', 'opinion', 'b');
    await syncOnce();
    expect(await status()).toMatchObject({ state: 'failed', code: 'server_lost' });
  });

  it('leaves out hidden stages, including a v2 stop-1 after alighting at the terminus', () => {
    const v2: Survey = { ...survey, version: 2, stages: survey.stages.map((s) => (s.id === 'stop' ? { ...s, repeatable: true } : s)) };
    const answer = (stageId: string, questionId: string, value: unknown = 1) => ({ stageId, questionId, value }) as Answer;
    const rows = [answer('ticket', 'ticket', { boardedAtOrigin: false, alightedAtTerminus: true }), answer('before', 'before-note'), answer('stop-1', 'stop-note'), answer('after', 'after-note')];
    const photos = [{ id: 'p', questionId: 'ticket-photo', deleted: 0 }] as Photo[];
    expect(contentOf(v2, rows, photos).answers.map((a) => a.stageId)).toEqual(['after', 'ticket']);
    expect(contentOf(v2, rows, photos).photos).toEqual(['p']);
  });
});
