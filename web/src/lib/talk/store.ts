/**
 * 공지와 문의(server/API.md). KTX_SYNC 빌드에만 들어간다.
 * 쓰는 글과 보낼 것은 계정의 저장소(outbox)에 두어 로그아웃·원격 삭제 때 함께 지워진다.
 * 서버가 받았다고 확인하기 전에는 지우지 않고, 누를 때 만든 ID로 다시 보낸다.
 * 서버에서 읽은 것은 오프라인에서도 볼 수 있게 meta의 talk:* 에 둔다.
 */
import { request, unauthorized, type Reply } from '../account/session';
import { readAccount } from '../account/store';
import { db, type Outgoing } from '../storage/db';
import { keyed } from '../storage/keys';
import { Forbidden, Transient, Unauthenticated } from '../sync/sync';

/** createdAt은 발행 시각. queued는 아직 보내지 않은 새 공지, pending은 아직 보내지 않은 수정·삭제 */
export type Notice = { id: string; title: string; body: string; important: boolean; createdAt: number; readAt: number | null; revision?: number; confirmRevision?: number; editedAt?: number | null; scheduled?: boolean; readCount?: number; audienceCount?: number; queued?: Outgoing; pending?: Outgoing };
export type Message = { id: string; from: 'evaluator' | 'staff'; mine: boolean; body: string; createdAt: number; authorName?: string; queued?: Outgoing };
export type Inquiry = { id: string; title: string; createdAt: number; lastMessageAt: number; awaiting: 'staff' | 'evaluator'; evaluatorId?: string; evaluatorName?: string; queued?: Outgoing };
export type Thread = Inquiry & { messages: Message[] };

const NOTICES = 'talk:notices', INQUIRIES = 'talk:inquiries';
const threadKey = (id: string) => `talk:thread:${id}`;
const cached = async <T>(key: string) => (await db.meta.get(key))?.value as T | undefined;

// ── 쓰는 중인 글 ────────────────────────────────────────────
export type Draft = { title?: string; body?: string; important?: boolean; evaluatorId?: string; at?: string; reconfirm?: boolean; revision?: number };
export const getDraft = async (name: string): Promise<Draft | undefined> => db.outbox.get(`draft:${name}`);

/** 글이 비면 지운다. 저장 실패는 writes.ts의 save()가 알린다. */
export function saveDraft(name: string, { title, body, important, evaluatorId, at, reconfirm, revision }: Draft): Promise<void> {
  const key = `draft:${name}`;
  const write = db.transaction('rw', db.outbox, async () => {
    if (title?.trim() || body?.trim()) await db.outbox.put({ key, kind: 'draft', title, body, important, evaluatorId, at, reconfirm, revision, createdAt: Date.now() });
    else await db.outbox.delete(key);
  });
  return keyed(`talk:${name}`, Promise.resolve(write));
}

// ── 보내기 누르기 ───────────────────────────────────────────
/** 쓰던 글을 지우고 보낼 것으로 옮긴다. 둘은 함께 되거나 함께 안 된다. */
function queue(draft: string, item: Outgoing): Promise<void> {
  const write = db.transaction('rw', db.outbox, async () => {
    // 같은 ID를 다시 써도 한 건이다
    await db.outbox.put(item);
    await db.outbox.delete(`draft:${draft}`);
  });
  return keyed(`talk:${draft}`, Promise.resolve(write));
}
const id = () => crypto.randomUUID();
/** 보낼 것 하나의 ID와 쓴 시각. 저장에 실패해 다시 해도 처음 누를 때의 것을 쓴다 */
export type Ids = { id: string; messageId: string; createdAt: number };
export const newIds = (): Ids => ({ id: id(), messageId: id(), createdAt: Date.now() });

export function ask(draft: string, title: string, body: string, to?: { id: string; name: string }, ids = newIds()): { inquiryId: string; done: Promise<void> } {
  const { id: inquiryId, messageId, createdAt } = ids;
  const item: Outgoing = { key: `send:${inquiryId}`, kind: 'inquiry', inquiryId, messageId, title: title.trim(), body: body.trim(), createdAt, evaluatorId: to?.id, evaluatorName: to?.name };
  return { inquiryId, done: queue(draft, item) };
}
export function reply(draft: string, inquiryId: string, body: string, ids = newIds()): Promise<void> {
  const { messageId, createdAt } = ids;
  return queue(draft, { key: `send:${messageId}`, kind: 'message', inquiryId, messageId, body: body.trim(), createdAt });
}
export function announce(draft: string, title: string, body: string, important: boolean, ids = newIds(), publishAt: number | null = null): Promise<void> {
  const { id: noticeId, createdAt } = ids;
  return queue(draft, { key: `send:${noticeId}`, kind: 'notice', noticeId, title: title.trim(), body: body.trim(), important, publishAt, createdAt });
}
export type Change = { title: string; body: string; important: boolean; publishAt: number | null; reconfirm: boolean; revision: number };
export function editNotice(draft: string, noticeId: string, change: Change, ids = newIds()): Promise<void> {
  const { id: editId, createdAt } = ids;
  return queue(draft, { ...change, key: `send:${editId}`, kind: 'edit', noticeId, editId, title: change.title.trim(), body: change.body.trim(), createdAt });
}
/** 지운 공지의 고치던 글과 보내지 않은 수정은 갈 곳이 없으므로 함께 지운다(화면에서 확인받는다) */
export function removeNotice(noticeId: string): Promise<void> {
  const write = db.transaction('rw', db.outbox, async () => {
    await db.outbox.filter((o) => o.kind === 'edit' && o.noticeId === noticeId).delete();
    await db.outbox.delete(`draft:edit:${noticeId}`);
    await db.outbox.put({ key: `remove:${noticeId}`, kind: 'remove', noticeId, createdAt: Date.now() });
  });
  return keyed(`talk:remove:${noticeId}`, Promise.resolve(write));
}
/** 고치던 글을 버린다 */
export const discardDraft = (name: string) => db.outbox.delete(`draft:${name}`);
/** 고치던 글이 있는 공지 */
export const editingNotices = async () => new Set((await db.outbox.where('key').startsWith('draft:edit:').primaryKeys()).map((k) => String(k).slice('draft:edit:'.length)));
export async function confirmRead(noticeId: string, revision = 1): Promise<void> {
  await db.outbox.put({ key: `read:${noticeId}`, kind: 'read', noticeId, revision, createdAt: Date.now() });
}

/** 거절된 글을 글 칸으로 되돌린다. 쓰던 글이 있으면 그 아래에 붙인다. */
export function takeBack(key: string): Promise<void> {
  return db.transaction('rw', db.outbox, db.meta, async () => {
    const item = await db.outbox.get(key);
    if (!item?.error) return;
    if (item.kind === 'remove') return db.outbox.delete(key);
    // 지운 공지의 수정은 새 공지 칸으로 간다
    const editing = item.kind === 'edit' && item.error !== 'notice_deleted';
    const name = editing ? `edit:${item.noticeId}` : item.kind === 'message' ? `reply:${item.inquiryId}` : item.kind === 'notice' || item.kind === 'edit' ? 'notice' : 'new';
    const old = await db.outbox.get(`draft:${name}`);
    // 다시 고칠 때는 지금 받아 둔 판을 바탕으로 한다
    const current = editing ? (await cached<Notice[]>(NOTICES))?.find((n) => n.id === item.noticeId) : undefined;
    const join = (a?: string, b?: string) => [a, b].filter((x) => x?.trim()).join('\n\n');
    await db.outbox.put({ key: `draft:${name}`, kind: 'draft', title: old?.title || item.title, body: join(old?.body, item.body), important: item.important, evaluatorId: item.evaluatorId, at: item.publishAt ? toKorea(item.publishAt) : '', reconfirm: item.reconfirm, revision: current?.revision ?? item.revision, createdAt: Date.now() });
    // 새 문의에 이어 쓴 답장은 문의가 없어지면 갈 곳이 없으므로 함께 옮긴다
    if (item.kind === 'inquiry') {
      const replies = (await db.outbox.toArray()).filter((o) => o.inquiryId === item.inquiryId && o.key !== key);
      // 그 문의에 쓰다 만 답장도 옮긴다(맨 뒤에)
      const typed = await db.outbox.get(`draft:reply:${item.inquiryId}`);
      for (const other of [...replies.sort((a, b) => a.createdAt - b.createdAt), ...(typed ? [typed] : [])]) {
        const draft = (await db.outbox.get(`draft:${name}`))!;
        await db.outbox.put({ ...draft, body: join(draft.body, other.body) });
        await db.outbox.delete(other.key);
      }
    }
    await db.outbox.delete(key);
  });
}

/** 남이 지운 공지의 고치던 글과 보낼 수정. 공지가 목록에 없어 여기에서 따로 보여준다 */
export type Orphan = { noticeId: string; item: Outgoing };
export function orphans(): Promise<Orphan[]> {
  return db.transaction('r', db.meta, db.outbox, async () => {
    const list = await cached<Notice[]>(NOTICES);
    if (!list) return [];
    const there = new Set(list.map((n) => n.id));
    return (await db.outbox.toArray())
      .map((item) => ({ item, noticeId: item.kind === 'edit' ? item.noticeId! : item.key.startsWith('draft:edit:') ? item.key.slice('draft:edit:'.length) : '' }))
      .filter((o) => o.noticeId && !there.has(o.noticeId));
  });
}
/** 지운 공지의 고치던 글을 새 공지 칸으로 옮긴다. 쓰던 글이 있으면 그 아래에 붙인다. */
export function moveDraft(noticeId: string): Promise<void> {
  return db.transaction('rw', db.outbox, async () => {
    const [from, old] = await Promise.all([db.outbox.get(`draft:edit:${noticeId}`), db.outbox.get('draft:notice')]);
    if (!from) return;
    await db.outbox.put({ key: 'draft:notice', kind: 'draft', title: old?.title || from.title, body: [old?.body, from.body].filter((x) => x?.trim()).join('\n\n'), important: from.important, createdAt: Date.now() });
    await db.outbox.delete(from.key);
  });
}

/** 로그아웃하면 잃는 글의 수. 확인 표시는 글이 아니어서 세지 않는다. */
export const unsentTexts = () => db.outbox.filter((o) => o.kind !== 'read').count();

// ── 보내기 ──────────────────────────────────────────────────
async function answered(reply: Reply | undefined): Promise<Reply> {
  if (!reply) throw new Transient('offline');
  if (reply.status === 401) {
    await unauthorized(reply.status, reply.data);
    throw new Unauthenticated('login');
  }
  if (reply.status === 403) throw new Forbidden('talk');
  if (reply.status === 429 || reply.status >= 500) throw new Transient(String(reply.status));
  return reply;
}
const codeOf = (reply: Reply) => (reply.data as { detail?: { code?: string } } | undefined)?.detail?.code ?? String(reply.status);

function call(item: Outgoing): Promise<Reply | undefined> {
  const { title, body, createdAt, important, evaluatorId, publishAt, reconfirm, revision } = item;
  if (item.kind === 'inquiry') return request('PUT', `/inquiries/${item.inquiryId}`, { title, message: { id: item.messageId, body, createdAt }, ...(evaluatorId && { evaluatorId }) });
  if (item.kind === 'message') return request('PUT', `/inquiries/${item.inquiryId}/messages/${item.messageId}`, { body, createdAt });
  if (item.kind === 'notice') return request('PUT', `/notices/${item.noticeId}`, { title, body, important, ...(publishAt != null && { publishAt }) });
  if (item.kind === 'edit') return request('PUT', `/notices/${item.noticeId}/edits/${item.editId}`, { title, body, important, publishAt, reconfirm, baseRevision: revision });
  if (item.kind === 'remove') return request('DELETE', `/notices/${item.noticeId}`);
  return request('PUT', `/notices/${item.noticeId}/read`, revision ? { revision } : undefined);
}

/** 받았다는 답을 받은 것을 저장해 둔 목록에 넣고 보낼 것에서 뺀다. 한 번에 해서 화면에서 사라지지 않는다. */
function accept(item: Outgoing, data: unknown): Promise<void> {
  return db.transaction('rw', db.outbox, db.meta, async () => {
    const change = async (to: (n: Notice) => Notice | undefined) => {
      const list = await cached<Notice[]>(NOTICES);
      if (list) await db.meta.put({ key: NOTICES, value: list.flatMap((n) => (n.id === item.noticeId ? (to(n) ?? []) : n)) });
    };
    if (item.kind === 'read') await change((n) => ({ ...n, readAt: readAt(n, item) }));
    else if (item.kind === 'remove') await change(() => undefined);
    else if (item.kind === 'edit') await change((n) => ({ ...n, title: item.title!, body: item.body!, important: !!item.important }));
    else if (item.kind === 'notice') {
      await upsert(NOTICES, data as Notice);
    } else {
      const thread = data as Thread;
      const { messages: _, ...summary } = thread;
      await db.meta.put({ key: threadKey(thread.id), value: thread });
      await upsert(INQUIRIES, summary);
    }
    await db.outbox.delete(item.key);
  });
}
/** 다시 확인받기로 한 것은 앞 판의 확인을 세지 않는다 */
const readAt = (n: Notice, read?: Outgoing) => n.readAt ?? (read && (read.revision ?? 1) >= (n.confirmRevision ?? 1) ? read.createdAt : null);
async function upsert(key: string, item: { id: string }): Promise<void> {
  const list = (await cached<{ id: string }[]>(key)) ?? [];
  await db.meta.put({ key, value: [item, ...list.filter((x) => x.id !== item.id)] });
}

/**
 * 보낼 것을 누른 순서로 보낸다. 부르는 쪽(sync/scheduler.ts)이 세션의 주인을 먼저 확인한다.
 * 거절된 것은 code를 적어 두고 retry일 때만 다시 보낸다.
 */
export async function flush(retry = false): Promise<void> {
  // 같은 시각이면 새 문의가 먼저다. 저장소의 순서(무작위 ID)로는 답장이 앞설 수 있다
  const opens = (o: Outgoing) => Number(o.kind === 'inquiry');
  const items = (await db.outbox.toArray()).filter((o) => o.kind !== 'draft').sort((a, b) => a.createdAt - b.createdAt || opens(b) - opens(a));
  // 서버가 아직 받지 않은 새 문의에는 답장을 보낼 수 없다
  const unopened = new Set(items.filter((o) => o.kind === 'inquiry').map((o) => o.inquiryId));
  for (const item of items) {
    if ((item.error && !retry) || (item.kind === 'message' && unopened.has(item.inquiryId))) continue;
    const reply = await answered(await call(item));
    const notice = item.kind === 'notice' || item.kind === 'edit' || item.kind === 'remove';
    // 이미 없는 것의 삭제는 끝난 것이다
    if ((reply.status >= 200 && reply.status < 300) || (item.kind === 'remove' && reply.status === 404)) {
      await accept(item, reply.data);
      if (item.kind === 'inquiry') unopened.delete(item.inquiryId);
      // 확인한 사람의 수와 순서는 목록으로 받는다
      if (notice) await fetchNotices().catch(() => {});
    } else if (item.kind === 'notice' && codeOf(reply) === 'notice_deleted') {
      // 서버가 받았던 새 공지를 그 뒤에 누가 지웠다
      await db.outbox.delete(item.key);
    } else if (item.kind === 'read') await db.outbox.delete(item.key);
    else {
      // 글 칸으로 되돌릴 때 지금의 공지를 바탕으로 하도록 먼저 받아 둔다
      if (notice) await fetchNotices().catch(() => {});
      await db.outbox.update(item.key, { error: codeOf(reply) });
    }
  }
}

// ── 받기 ────────────────────────────────────────────────────
async function get<T>(path: string): Promise<T> {
  const reply = await answered(await request('GET', path));
  if (reply.status !== 200) throw new Transient(codeOf(reply));
  return reply.data as T;
}
export async function fetchNotices(): Promise<void> {
  const { notices } = await get<{ notices: Notice[] }>('/notices');
  await db.meta.put({ key: NOTICES, value: notices });
}
export async function fetchInquiries(): Promise<void> {
  const { inquiries } = await get<{ inquiries: Inquiry[] }>('/inquiries');
  await db.meta.put({ key: INQUIRIES, value: inquiries });
}
export async function fetchThread(inquiryId: string): Promise<void> {
  // 아직 보내지 않은 새 문의는 서버에 없다
  if (await db.outbox.get(`send:${inquiryId}`)) return;
  const thread = await get<Thread>(`/inquiries/${inquiryId}`);
  await db.meta.put({ key: threadKey(inquiryId), value: thread });
}

// ── 화면에 보일 것: 받아 둔 것과 아직 보내지 않은 것 ──────────
const pending = async (kind: Outgoing['kind']) => (await db.outbox.toArray()).filter((o) => o.kind === kind).sort((a, b) => a.createdAt - b.createdAt);

export function notices(): Promise<Notice[]> {
  return db.transaction('r', db.meta, db.outbox, async () => {
    const [list = [], sending, edits, removes, reads] = await Promise.all([cached<Notice[]>(NOTICES), pending('notice'), pending('edit'), pending('remove'), pending('read')]);
    const read = new Map(reads.map((r) => [r.noticeId, r]));
    const changes = new Map([...edits, ...removes].map((o) => [o.noticeId, o]));
    // 서버가 받았으나 답을 잃은 새 공지는 목록에도 있다. 한 번만 보인다
    const waiting = new Set(sending.map((o) => o.noticeId));
    return [
      ...sending.reverse().map((o) => ({ id: o.noticeId!, title: o.title!, body: o.body!, important: !!o.important, createdAt: o.publishAt ?? o.createdAt, readAt: null, scheduled: !!o.publishAt && o.publishAt > Date.now(), queued: o })),
      ...list.filter((n) => !waiting.has(n.id)).map((n) => ({ ...n, readAt: readAt(n, read.get(n.id)), pending: changes.get(n.id) }))
    ];
  });
}

const summaryOf = (o: Outgoing): Inquiry => ({ id: o.inquiryId!, title: o.title!, createdAt: o.createdAt, lastMessageAt: o.createdAt, awaiting: o.evaluatorId ? 'evaluator' : 'staff', evaluatorId: o.evaluatorId, evaluatorName: o.evaluatorName, queued: o });

export function inquiries(): Promise<Inquiry[]> {
  return db.transaction('r', db.meta, db.outbox, async () => {
    const [list = [], sending] = await Promise.all([cached<Inquiry[]>(INQUIRIES), pending('inquiry')]);
    const waiting = new Set(sending.map((o) => o.inquiryId));
    return [...sending.reverse().map(summaryOf), ...list.filter((q) => !waiting.has(q.id))];
  });
}

export function thread(inquiryId: string): Promise<Thread | null> {
  return db.transaction('r', db.meta, db.outbox, async () => {
    const [saved, opening, replies] = await Promise.all([cached<Thread>(threadKey(inquiryId)), pending('inquiry'), pending('message')]);
    const first = opening.find((o) => o.inquiryId === inquiryId);
    const listed = (await cached<Inquiry[]>(INQUIRIES))?.find((q) => q.id === inquiryId);
    const base = saved ?? (first ? { ...summaryOf(first), messages: [] } : listed ? { ...listed, messages: [] } : null);
    if (!base) return null;
    const from = readRole() === 'evaluator' ? 'evaluator' : 'staff';
    const queued = [...(first && !saved ? [first] : []), ...replies.filter((o) => o.inquiryId === inquiryId)]
      .filter((o) => !base.messages.some((m) => m.id === o.messageId))
      .map((o): Message => ({ id: o.messageId!, from, mine: true, body: o.body!, createdAt: o.createdAt, queued: o }));
    return { ...base, messages: [...base.messages, ...queued] };
  });
}
function readRole() {
  const account = readAccount();
  return account?.userId ? account.role : undefined;
}

const messages: Record<string, string> = {
  account_inactive_new_content: '계정이 비활성화된 뒤에 쓴 글이라 받지 않았습니다. 운영자에게 알려 주세요.',
  user_inactive: '받는 사람이 비활성 계정입니다.',
  not_an_evaluator: '받는 사람이 평가자가 아닙니다.',
  unknown_inquiry: '문의를 찾을 수 없습니다.',
  notice_changed: '다른 사람이 먼저 고쳤습니다. 지금 공지를 확인하고 다시 고쳐 주세요.',
  notice_deleted: '그사이 삭제된 공지입니다.',
  notice_published: '이미 발행된 공지라 다시 예약할 수 없습니다.',
  invalid_request: '적은 내용을 서버가 받지 않았습니다. 고쳐서 다시 보내 주세요.'
};
export const rejection = (code: string) => messages[code] ?? `서버가 받지 않았습니다. (${code})`;

/** "12월 24일 오후 3:05" */
export const shortTime = (t: number) => new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 관리자가 물을 평가자. 오프라인에서도 고를 수 있게 이름만 둔다. */
export type Person = { id: string; name: string };
const EVALUATORS = 'talk:evaluators';
export const evaluators = async () => (await cached<Person[]>(EVALUATORS)) ?? [];
export async function fetchEvaluators(): Promise<void> {
  const { users } = await get<{ users: (Person & { role: string; active: boolean })[] }>('/users');
  await db.meta.put({ key: EVALUATORS, value: users.filter((u) => u.role === 'evaluator' && u.active).map(({ id, name }) => ({ id, name })) });
}
export const readers = (noticeId: string) => get<{ users: { userId: string; name: string; readAt: number | null }[] }>(`/notices/${noticeId}/reads`).then((r) => r.users);

const KOREA = 9 * 3_600_000;
/** 발행 시각은 휴대폰의 시간대와 상관없이 한국 시간으로 적고 읽는다. datetime-local 칸의 값 ↔ ms */
export const toKorea = (t: number) => new Date(t + KOREA).toISOString().slice(0, 16);
export const fromKorea = (value: string) => Date.parse(`${value}:00+09:00`);
export const koreaTime = (t: number) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
