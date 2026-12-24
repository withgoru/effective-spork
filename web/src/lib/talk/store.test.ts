import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unsent } from '../account/session';
import { db } from '../storage/db';
import { announce, ask, confirmRead, editNotice, flush, fromKorea, getDraft, inquiries, moveDraft, notices, orphans, removeNotice, reply, saveDraft, takeBack, thread, toKorea } from './store';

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
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.data), { status: reply.status });
  });
  await db.delete();
  await db.open();
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

/** server/API.md처럼 받은 것으로 대화를 돌려준다 */
const accepted = ({ url, body }: Call) => {
  const [, , , inquiryId, , messageId] = url.split('/');
  const message = body.message ?? { ...body, id: messageId };
  return { status: 201, data: { id: inquiryId, title: body.title ?? '제목', createdAt: 1, lastMessageAt: 2, awaiting: 'staff', messages: [{ id: message.id, from: 'evaluator', mine: true, body: message.body, createdAt: 2 }] } };
};

describe('drafts', () => {
  it('keeps what is being typed, drops blank text, and counts it as unsent', async () => {
    await saveDraft('reply:a', { body: '쓰는 중' });
    await saveDraft('new', { title: ' ', body: '\n' });
    expect(await getDraft('reply:a')).toMatchObject({ body: '쓰는 중' });
    expect(await getDraft('new')).toBeUndefined();
    expect((await unsent()).texts).toBe(1);
  });
});

describe('sending', () => {
  it('keeps the text and the same ids until the server says it has it', async () => {
    await saveDraft('new', { title: '제목', body: '내용' });
    const { inquiryId, done } = ask('new', ' 제목 ', '내용');
    await done;
    expect(await getDraft('new')).toBeUndefined();
    await expect(flush()).rejects.toThrow('offline');
    answer = () => ({ status: 503 });
    await expect(flush()).rejects.toThrow('503');
    expect((await unsent()).texts).toBe(1);
    expect(await inquiries()).toMatchObject([{ id: inquiryId, queued: { kind: 'inquiry' } }]);

    answer = accepted;
    await flush();
    expect(new Set(calls.map((c) => c.url + c.body.message.id)).size).toBe(1);
    expect(calls.at(-1)!.body).toEqual(calls[0].body);
    expect((await unsent()).texts).toBe(0);
    // 받은 뒤에도 화면에서 사라지지 않는다
    expect((await thread(inquiryId))!.messages).toMatchObject([{ body: '내용' }]);
    expect((await inquiries())[0].queued).toBeUndefined();
  });

  it('sends a reply only after the server has the new thread', async () => {
    const { inquiryId, done } = ask('new', '제목', '첫 글');
    await done;
    await reply(`reply:${inquiryId}`, inquiryId, '이어서');
    expect((await thread(inquiryId))!.messages.map((m) => m.body)).toEqual(['첫 글', '이어서']);
    answer = (call) => (call.url.includes('/messages/') ? accepted(call) : { status: 409, data: { detail: { code: 'account_inactive_new_content' } } });
    await flush();
    expect(calls).toHaveLength(1);
    expect((await unsent()).texts).toBe(2);
    // 거절된 것은 시키기 전에는 다시 보내지 않는다
    await flush();
    expect(calls).toHaveLength(1);
    answer = accepted;
    await flush(true);
    expect(calls.map((c) => c.url.includes('/messages/'))).toEqual([false, false, true]);
    expect((await unsent()).texts).toBe(0);
  });

  it('sends the new thread first when its reply has the same time', async () => {
    // 저장소의 순서로는 답장(send:a)이 새 문의(send:z)보다 앞이다
    await ask('new', '제목', '첫 글', undefined, { id: 'z', messageId: 'm', createdAt: 1 }).done;
    await reply('reply:z', 'z', '이어서', { id: 'x', messageId: 'a', createdAt: 1 });
    answer = accepted;
    await flush();
    expect(calls.map((c) => c.url)).toEqual(['/api/inquiries/z', '/api/inquiries/z/messages/a']);
  });

  it('gives rejected text back to the box, with the replies that had nowhere to go', async () => {
    const { inquiryId, done } = ask('new', '제목', '첫 글');
    await done;
    await reply(`reply:${inquiryId}`, inquiryId, '이어서');
    await saveDraft(`reply:${inquiryId}`, { body: '쓰다 만 것' });
    answer = () => ({ status: 422, data: { detail: { code: 'invalid_request' } } });
    await flush();
    await saveDraft('new', { body: '먼저 쓰던 글' });
    const [{ queued }] = await inquiries();
    await takeBack(queued!.key);
    expect(await getDraft('new')).toMatchObject({ title: '제목', body: '먼저 쓰던 글\n\n첫 글\n\n이어서\n\n쓰다 만 것' });
    expect(await db.outbox.count()).toBe(1);
  });

  it('shows a confirmation at once and does not count it as text', async () => {
    await db.meta.put({ key: 'talk:notices', value: [{ id: 'n', title: 't', body: 'b', important: true, createdAt: 1, readAt: null }] });
    await confirmRead('n');
    expect((await notices())[0].readAt).not.toBeNull();
    expect((await unsent()).texts).toBe(0);
    answer = () => ({ status: 204 });
    await flush();
    expect(calls[0].url).toBe('/api/notices/n/read');
    expect((await notices())[0].readAt).not.toBeNull();
    expect(await db.outbox.count()).toBe(0);
  });

  it('keeps a notice until it is received', async () => {
    await announce('notice', '제목', '내용', true);
    expect((await unsent()).texts).toBe(1);
    answer = ({ body }) => ({ status: 201, data: { ...body, id: 'x', createdAt: 1, readAt: null } });
    await flush();
    expect((await unsent()).texts).toBe(0);
    expect(await notices()).toMatchObject([{ title: '제목', important: true }]);
  });
});

describe('upgrade', () => {
  it('adds the outbox without touching what version 1 stored', async () => {
    db.close();
    await Dexie.delete(db.name);
    const old = new Dexie(db.name);
    old.version(1).stores({ surveys: '[id+version]', evaluations: 'id, updatedAt', answers: '[evaluationId+stageId+questionId], evaluationId', photos: 'id, evaluationId', files: 'id', meta: 'key' });
    await old.table('evaluations').add({ id: 'e', updatedAt: 1, deleted: 0 });
    await old.table('answers').add({ evaluationId: 'e', stageId: 's', questionId: 'q', value: '남는다', localRev: 2, ackedRev: 1 });
    await old.table('files').add({ id: 'f', data: new Uint8Array([1, 2]).buffer });
    old.close();
    await db.open();
    expect(await db.answers.toArray()).toMatchObject([{ value: '남는다', localRev: 2, ackedRev: 1 }]);
    expect(await db.evaluations.count()).toBe(1);
    expect(new Uint8Array((await db.files.get('f'))!.data)).toEqual(new Uint8Array([1, 2]));
    expect(await db.outbox.count()).toBe(0);
  });
});

describe('notice changes', () => {
  const notice = { id: 'n', title: '제목', body: '내용', important: true, createdAt: 1, readAt: null, revision: 3, confirmRevision: 3 };
  const change = { title: '고친 제목', body: '고친 내용', important: true, publishAt: null, reconfirm: false, revision: 3 };
  const list = () => db.meta.put({ key: 'talk:notices', value: [notice] });
  const rejected = (code: string) => (call: Call) =>
    call.method === 'GET' ? { status: 200, data: { notices: code === 'notice_deleted' ? [] : [{ ...notice, revision: 4 }] } } : { status: code === 'notice_deleted' ? 410 : 409, data: { detail: { code } } };

  it('enters and reads publish times as Korea time', () => {
    expect(toKorea(Date.UTC(2026, 11, 31, 15, 30))).toBe('2027-01-01T00:30');
    expect(fromKorea('2027-01-01T00:30')).toBe(Date.UTC(2026, 11, 31, 15, 30));
  });

  it('resends an edit with the same id and gives it back on top of the newer notice', async () => {
    await list();
    await editNotice('edit:n', 'n', change);
    await expect(flush()).rejects.toThrow('offline');
    answer = rejected('notice_changed');
    await flush();
    const sent = calls.filter((c) => c.method === 'PUT');
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[0].body.baseRevision).toBe(3);
    await takeBack((await notices())[0].pending!.key);
    expect(await getDraft('edit:n')).toMatchObject({ title: '고친 제목', body: '고친 내용', revision: 4 });
  });

  it('keeps the text of an edit whose notice someone else deleted', async () => {
    await list();
    await editNotice('edit:n', 'n', change);
    answer = rejected('notice_deleted');
    await flush();
    expect(await notices()).toEqual([]);
    const [lost] = await orphans();
    await takeBack(lost.item.key);
    expect(await getDraft('notice')).toMatchObject({ title: '고친 제목', body: '고친 내용' });

    await saveDraft('edit:n', { title: '고치던 제목', body: '고치던 내용' });
    expect(await orphans()).toHaveLength(1);
    await moveDraft('n');
    expect(await getDraft('notice')).toMatchObject({ title: '고친 제목', body: '고친 내용\n\n고치던 내용' });
    expect(await orphans()).toEqual([]);
  });

  it('counts deleting as done when the server no longer has it, and drops its unsent edit', async () => {
    await list();
    await saveDraft('edit:n', { body: '고치던' });
    await editNotice('edit:x', 'n', change);
    await removeNotice('n');
    expect((await notices())[0].pending).toMatchObject({ kind: 'remove' });
    answer = (call) => (call.method === 'GET' ? { status: 200, data: { notices: [] } } : { status: 404, data: { detail: { code: 'unknown_notice' } } });
    await flush();
    expect(calls.map((c) => c.method)).toEqual(['DELETE', 'GET']);
    expect(await notices()).toEqual([]);
    expect((await unsent()).texts).toBe(0);
  });

  it('does not count a confirmation of an earlier version after asking to confirm again', async () => {
    await list();
    await confirmRead('n', 2);
    expect((await notices())[0].readAt).toBeNull();
    await confirmRead('n', 3);
    expect((await notices())[0].readAt).not.toBeNull();
  });
});
