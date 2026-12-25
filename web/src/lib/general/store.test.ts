import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unsent } from '../account/session';
import { db } from '../storage/db';
import { cleared, detail as cached, discard, fetchSurvey, fetchSurveys, flushSurveys, local, queueSubmit, surveyList, write } from './store';

type Call = { method: string; url: string; body: any };
let calls: Call[] = [];
let answer: (call: Call) => { status: number; data?: unknown } | undefined;

beforeEach(async () => {
  calls = [];
  answer = () => undefined;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = { method: init.method!, url, body: init.body && JSON.parse(init.body as string) };
    calls.push(call);
    const reply = answer(call);
    if (!reply) throw new TypeError('offline');
    return new Response(JSON.stringify(reply.data), { status: reply.status });
  });
  await db.delete();
  await db.open();
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

const detail = (more: object) => ({ id: 'a', title: '설문', anonymous: false, opensAt: 1, closesAt: null, closed: false, answered: false, definition: { title: '설문', stages: [] }, ...more });
const offline = () => expect(flushSurveys()).rejects.toThrow('offline');

describe('general survey answers', () => {
  it('keeps anonymous answers on the phone only and deletes them once the server has them', async () => {
    await write('a', true, 'q1', '첫 답');
    await flushSurveys();
    expect(calls).toEqual([]);
    expect((await unsent()).surveys).toBe(1);

    await queueSubmit('a', true, { q1: '첫 답' });
    await offline();
    // 보내기를 누른 뒤에는 바꾸지 않고 같은 것을 다시 보낸다
    await write('a', true, 'q1', '바꾼 답');
    answer = () => ({ status: 200, data: { answered: true } });
    await flushSurveys();
    expect(calls.map((c) => c.body.answers)).toEqual([{ q1: '첫 답' }, { q1: '첫 답' }]);
    expect(await local('a')).toBeUndefined();
    expect((await unsent()).surveys).toBe(0);
  });

  it('keeps a refused answer and lets it be edited again', async () => {
    await queueSubmit('a', true, { q1: '답' });
    answer = (c) => (c.method === 'PUT' ? { status: 409, data: { detail: { code: 'survey_closed' } } } : { status: 200, data: detail({ anonymous: true, closed: true }) });
    await flushSurveys();
    expect(await local('a')).toMatchObject({ answers: { q1: '답' }, error: 'survey_closed' });
    expect((await local('a'))!.submit).toBeUndefined();
  });

  it('merges a named draft saved elsewhere, keeping what was typed here', async () => {
    await write('a', false, 'q1', '이 휴대폰');
    const server = { answers: { q1: '다른 기기', q2: '다른 기기의 둘째' }, rev: 3 };
    answer = (c) =>
      c.method === 'GET' ? { status: 200, data: detail({ response: null, draftAnswers: server }) }
      : c.body.baseRev === 3 ? { status: 200, data: { rev: 4 } }
      : { status: 409, data: { detail: { code: 'draft_outdated', rev: 3 } } };
    await flushSurveys();
    expect(calls.at(-1)!.body.answers).toEqual({ q1: '이 휴대폰', q2: '다른 기기의 둘째' });
    expect(await local('a')).toMatchObject({ rev: 4, dirty: [] });
    expect((await unsent()).surveys).toBe(0);
  });

  it('does not drop named answers refused because another device submitted', async () => {
    await queueSubmit('a', false, { q1: '이 휴대폰' });
    answer = (c) => (c.method === 'PUT' ? { status: 409, data: { detail: { code: 'response_mismatch' } } } : { status: 200, data: detail({ answered: true, response: { answers: {}, submittedAt: 1 } }) });
    await flushSurveys();
    await fetchSurvey('a');
    expect(await local('a')).toMatchObject({ answers: { q1: '이 휴대폰' }, error: 'response_mismatch' });
  });

  it('keeps a survey whose audience dropped this person while they were writing', async () => {
    const brief = { id: 'a', title: '설문', anonymous: true, opensAt: 1, closesAt: null, closed: false, answered: false };
    let removed = false;
    answer = (c) =>
      c.url.endsWith('/general-surveys') ? { status: 200, data: { surveys: removed ? [] : [brief] } }
      : removed ? { status: 404, data: { detail: { code: 'unknown_survey' } } }
      : { status: 200, data: detail({ anonymous: true }) };
    await fetchSurveys();
    await write('a', true, 'q1', '쓰던 답');
    removed = true;
    await queueSubmit('a', true, { q1: '쓰던 답' });
    await flushSurveys();
    await fetchSurveys();
    expect(await local('a')).toMatchObject({ answers: { q1: '쓰던 답' }, error: 'unknown_survey' });
    expect(await surveyList()).toMatchObject([{ id: 'a', removed: true }]);
    expect(await cached('a')).toMatchObject({ removed: true });
    await discard('a');
    expect(await surveyList()).toEqual([]);
    expect(await cached('a')).toBeUndefined();
  });

  it('says so when an anonymous answer is cleared because another phone submitted', async () => {
    await write('a', true, 'q1', '쓰던 답');
    answer = () => ({ status: 200, data: detail({ anonymous: true, answered: true }) });
    await fetchSurvey('a');
    expect(await local('a')).toBeUndefined();
    expect(await cleared()).toEqual(['a']);
  });
});
