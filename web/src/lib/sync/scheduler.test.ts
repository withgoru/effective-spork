import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { survey } from '../survey/schema';
import { createEvaluation, db, saveAnswer } from '../storage/db';
import { backoff, DEBOUNCE, startSync } from './scheduler';
import { link } from './state.svelte';

let calls = 0, fail = false, stop: (() => void) | undefined;
const target = () => Object.assign(new EventTarget(), { visibilityState: 'visible' });
const events = target();

beforeEach(async () => {
  await db.delete();
  await db.open();
  calls = 0;
  fail = false;
  vi.stubGlobal('document', events);
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events));
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls++;
    if (fail) throw new TypeError('down');
    // 보내기 전에 서버와 비교하는 요청
    if (init.method === 'GET') {
      calls--;
      if (path.endsWith('/submissions')) return Response.json({ submissions: [] });
      if (path.endsWith('/evaluations')) return Response.json({ evaluations: [], deletedIds: [] });
      const id = path.split('/').at(-1)!;
      const evaluation = (await db.evaluations.get(id))!;
      const answers = (await db.answers.toArray()).filter((a) => a.ackedRev > 0).map((a) => ({ stageId: a.stageId, questionId: a.questionId, value: a.value, serverRev: a.baseServerRev, updatedAt: a.updatedAt }));
      return Response.json({ evaluation: { ...evaluation, lastStage: null, lastQuestion: null }, answers, photos: [], deletedPhotoIds: [] });
    }
    const body = JSON.parse(init.body as string);
    if (path.endsWith('/answers')) return Response.json({ results: body.answers.map((a: any) => ({ ...a, serverRev: 1, status: 'applied', displaced: null })) });
    return Response.json(path.includes('/surveys/') ? body : { id: path.split('/').at(-1) });
  });
});
afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
  db.close();
});

const sent = async () => (await db.answers.toArray()).every((a) => a.ackedRev === a.localRev);

it('sends on open, after input, and retries with growing delays until reconnected', async () => {
  const id = await createEvaluation(survey);
  stop = startSync();
  await vi.waitFor(() => expect(calls).toBe(2));
  await saveAnswer(id, 'end', 'opinion', 'a');
  await vi.waitFor(async () => expect(await sent()).toBe(true), { timeout: DEBOUNCE + 2000 });

  fail = true;
  await saveAnswer(id, 'end', 'opinion', 'ab');
  await vi.waitFor(() => expect(link.error).toBe('server'), { timeout: DEBOUNCE + 2000 });
  fail = false;
  events.dispatchEvent(new Event('online'));
  await vi.waitFor(async () => expect(await sent()).toBe(true));
  await vi.waitFor(() => expect(link.error).toBe(''));
  expect([backoff(1), backoff(2), backoff(20)]).toEqual([5000, 10000, 120000]);
}, 15_000);

it('keeps sending while the comparison with the server fails', async () => {
  const send = globalThis.fetch;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => (init.method === 'GET' ? new Response('', { status: 500 }) : send(path, init)));
  const id = await createEvaluation(survey);
  stop = startSync();
  await vi.waitFor(() => expect(calls).toBe(2));
  await saveAnswer(id, 'end', 'opinion', 'a');
  await vi.waitFor(async () => expect(await sent()).toBe(true), { timeout: DEBOUNCE + 2000 });
  expect(link.error).toBe('');
}, 10_000);

it('pushes without waiting for the comparison of other evaluations', async () => {
  const send = globalThis.fetch;
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => (init.method === 'GET' ? new Promise<Response>(() => {}) : send(path, init)));
  const id = await createEvaluation(survey);
  await saveAnswer(id, 'end', 'opinion', 'a');
  stop = startSync();
  await vi.waitFor(async () => expect(await sent()).toBe(true), { timeout: 2000 });
});
