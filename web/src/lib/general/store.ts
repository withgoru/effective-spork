/**
 * 평가자의 일반 설문(server/API.md '일반 설문'). KTX_SYNC 빌드에만 들어간다.
 * 받은 설문과 쓰는 중인 답은 계정의 저장소(meta)에 두어 로그아웃·원격 삭제 때 함께 지워진다.
 * 익명 설문의 답은 휴대폰에만 두고, 제출을 서버가 받았다고 확인하면 지운다.
 * 기명 설문은 서버에도 임시 저장한다. 다른 기기와 어긋나면 이 휴대폰에서 고친 문항은 이 휴대폰의 값을 쓴다.
 */
import { request, unauthorized, type Reply } from '../account/session';
import { db } from '../storage/db';
import { keyed } from '../storage/keys';
import { Forbidden, Transient, Unauthenticated } from '../sync/sync';
import { canonical } from '../survey/canonical';
import type { Stage } from '../survey/schema';

export type Definition = { title: string; description?: string; stages: Stage[] };
export type Answers = Record<string, unknown>;
export type Brief = { id: string; title: string; anonymous: boolean; opensAt: number; closesAt: number | null; closed: boolean; answered: boolean; /** 대상에서 빠졌지만 쓴 답이 남아 있어 담아 둔 것 */ removed?: true };
export type Detail = Brief & {
  definition: Definition;
  response?: { answers: Answers; submittedAt: number } | null;
  draftAnswers?: { answers: Answers; rev: number } | null;
};
/** 이 휴대폰에서 쓰는 중이거나 보내기를 누른 답 */
export type Local = {
  id: string;
  anonymous: boolean;
  answers: Answers;
  /** 서버의 임시 저장본에 아직 반영하지 못한 문항 */
  dirty: string[];
  /** 마지막으로 맞춘 임시 저장본의 rev */
  rev: number;
  /** 서버의 임시 저장본을 받아 합친 횟수. 화면이 입력칸을 다시 그린다 */
  merged: number;
  writtenAt: number;
  /** 제출을 눌렀다. 답을 고치지 않고 서버가 답할 때까지 같은 것을 다시 보낸다 */
  submit?: true;
  /** 다시 보내도 소용없는 거절의 code. 답은 그대로 둔다 */
  error?: string;
};

const LIST = 'general:list';
const oneKey = (id: string) => `general:one:${id}`;
const PREFIX = 'general:answers:';
const localKey = (id: string) => PREFIX + id;
/** 다른 휴대폰에서 제출해 여기 쓰던 익명 답을 지웠다는 표시 */
const CLEARED = 'general:cleared:';
export const cleared = async () => (await db.meta.where('key').startsWith(CLEARED).toArray()).map((row) => row.key.slice(CLEARED.length));
const get = async <T>(key: string) => (await db.meta.get(key))?.value as T | undefined;
const put = (key: string, value: unknown) => db.meta.put({ key, value });

export const surveyList = async () => (await get<Brief[]>(LIST)) ?? [];
export const detail = (id: string) => get<Detail>(oneKey(id));
export const local = (id: string) => get<Local>(localKey(id));
export const locals = async () => (await db.meta.where('key').startsWith(PREFIX).toArray()).map((row) => row.value as Local);

/** 서버에 없는 답이 있는 설문. 로그아웃하면 잃는다. */
const unsaved = (l: Local) => (l.anonymous || !!l.submit || !!l.error || l.dirty.length > 0) && Object.keys(l.answers).length > 0;
export const unsentSurveys = async () => (await locals()).filter(unsaved).length;

const fresh = (id: string, anonymous: boolean): Local => ({ id, anonymous, answers: {}, dirty: [], rev: 0, merged: 0, writtenAt: Date.now() });

/** 답 하나를 적는다. 제출을 누른 뒤에는 바꾸지 않는다. */
export function write(id: string, anonymous: boolean, questionId: string, value: unknown): Promise<void> {
  const copy: unknown = value === undefined ? null : JSON.parse(JSON.stringify(value));
  const done = db.transaction('rw', db.meta, async () => {
    const record = (await local(id)) ?? fresh(id, anonymous);
    if (record.submit) return;
    record.answers[questionId] = copy;
    if (!anonymous && !record.dirty.includes(questionId)) record.dirty.push(questionId);
    delete record.error;
    await put(localKey(id), { ...record, writtenAt: Date.now() });
  });
  return keyed(`general:${JSON.stringify([id, questionId])}`, Promise.resolve(done));
}

/** 화면에 있는 답 그대로 보낼 것으로 적는다 */
export function queueSubmit(id: string, anonymous: boolean, answers: Answers): Promise<void> {
  const copy = JSON.parse(JSON.stringify(answers)) as Answers;
  const done = db.transaction('rw', db.meta, async () => {
    const record = (await local(id)) ?? fresh(id, anonymous);
    if (record.submit) return;
    delete record.error;
    await put(localKey(id), { ...record, answers: copy, submit: true, writtenAt: Date.now() });
  });
  return keyed(`general:submit:${id}`, Promise.resolve(done));
}

/** 제출하지 못한 답을 이 휴대폰에서 지운다(화면에서 확인받는다). 대상에서 빠진 설문은 설문도 지운다 */
export const discard = (id: string) =>
  db.transaction('rw', db.meta, async () => {
    await db.meta.delete(localKey(id));
    if ((await detail(id))?.removed) await forget(id);
  });

async function forget(id: string): Promise<void> {
  await db.meta.delete(oneKey(id));
  const list = await get<Brief[]>(LIST);
  if (list) await put(LIST, list.filter((b) => b.id !== id));
}

/** 대상에서 빠졌거나 없어졌다(404). 쓴 답이 있으면 설문을 남겨, 보고 지울 수 있게 한다 */
const gone = (id: string) =>
  db.transaction('rw', db.meta, async () => {
    const record = await local(id);
    const known = await detail(id);
    if (!record || !known || !Object.keys(record.answers).length) return forget(id);
    const { submit: _, ...kept } = record;
    await put(localKey(id), { ...kept, error: 'unknown_survey' });
    await put(oneKey(id), { ...known, closed: true, removed: true });
    const list = await get<Brief[]>(LIST);
    if (list) await put(LIST, list.map((b) => (b.id === id ? { ...b, closed: true, removed: true } : b)));
  });

async function answered(reply: Reply | undefined): Promise<Reply> {
  if (!reply) throw new Transient('offline');
  if (reply.status === 401) {
    await unauthorized(reply.status, reply.data);
    throw new Unauthenticated('login');
  }
  if (reply.status === 403) throw new Forbidden('general');
  if (reply.status === 429 || reply.status >= 500) throw new Transient(String(reply.status));
  return reply;
}
const codeOf = (reply: Reply) => (reply.data as { detail?: { code?: string } } | undefined)?.detail?.code ?? String(reply.status);
const path = (id: string) => `/general-surveys/${encodeURIComponent(id)}`;

/** 받은 설문을 담는다. 임시 저장본이 더 새것이면 고치지 않은 문항에 합친다. */
function accept(next: Detail): Promise<void> {
  return db.transaction('rw', db.meta, async () => {
    await put(oneKey(next.id), next);
    const list = await get<Brief[]>(LIST);
    if (list) await put(LIST, list.map((b) => (b.id === next.id ? { ...b, closed: next.closed, answered: next.answered } : b)));
    let record = await local(next.id);
    if (next.answered) {
      // 보낼 것은 보내서 서버의 답을 듣는다
      if (!record || record.submit) return;
      // 다른 기기에서 제출했다. 기명에서 서버에 없는 답(보내지 못했거나 거절된 것)은 남겨 알린다
      if (next.anonymous || (!record.dirty.length && !record.error)) {
        await db.meta.delete(localKey(next.id));
        if (next.anonymous && Object.keys(record.answers).length) await put(CLEARED + next.id, true);
      }
      else await put(localKey(next.id), { ...record, error: record.error ?? 'answered_elsewhere' });
      return;
    }
    const server = next.draftAnswers;
    if (!server || record?.submit || server.rev <= (record?.rev ?? 0)) return;
    record ??= fresh(next.id, false);
    const answers = { ...server.answers };
    for (const q of record.dirty) answers[q] = record.answers[q];
    await put(localKey(next.id), { ...record, answers, rev: server.rev, merged: record.merged + 1 });
  });
}

export async function fetchSurvey(id: string): Promise<void> {
  const reply = await answered(await request('GET', path(id), undefined, 8000));
  if (reply.status === 404) return gone(id);
  if (reply.status !== 200) throw new Transient(codeOf(reply));
  await accept(reply.data as Detail);
}

/** 목록을 받고, 답하지 않은 것은 오프라인에서도 답할 수 있게 문항까지 담는다 */
export async function fetchSurveys(): Promise<void> {
  const reply = await answered(await request('GET', '/general-surveys'));
  if (reply.status !== 200) throw new Transient(codeOf(reply));
  const { surveys } = reply.data as { surveys: Brief[] };
  // 목록에서 빠졌어도 쓴 답이 있는 설문은 남긴다
  const listed = new Set(surveys.map((s) => s.id));
  const orphans = (await locals()).filter((l) => !listed.has(l.id));
  await put(LIST, [...surveys, ...(await surveyList()).filter((b) => orphans.some((l) => l.id === b.id))]);
  for (const orphan of orphans) await fetchSurvey(orphan.id);
  for (const s of surveys) {
    const known = await detail(s.id);
    if (!s.answered && !s.closed && !known) await fetchSurvey(s.id);
    else if (s.answered && (await local(s.id))) await fetchSurvey(s.id);
  }
}

/** 서버가 받았다. 쓰던 답을 지우고 '제출함'으로 적는다 */
function sent(record: Local): Promise<void> {
  return db.transaction('rw', db.meta, async () => {
    const known = await detail(record.id);
    if (known) {
      await put(oneKey(record.id), { ...known, answered: true, ...(!record.anonymous && { response: { answers: record.answers, submittedAt: Date.now() }, draftAnswers: null }) });
    }
    const list = await get<Brief[]>(LIST);
    if (list) await put(LIST, list.map((b) => (b.id === record.id ? { ...b, answered: true } : b)));
    await db.meta.delete(localKey(record.id));
  });
}

/** 있으면 바꾼다 */
const change = (id: string, to: (record: Local) => Local) =>
  db.transaction('rw', db.meta, async () => {
    const record = await local(id);
    if (record) await put(localKey(id), to(record));
  });

async function submit(record: Local): Promise<void> {
  const reply = await answered(await request('PUT', `${path(record.id)}/response`, { answers: record.answers, writtenAt: record.writtenAt }));
  // 200은 이미 답한 것이다. 더 보내지 않는다
  if (reply.status === 200 || reply.status === 201) return sent(record);
  await change(record.id, ({ submit: _, ...r }) => ({ ...r, error: codeOf(reply) }));
  await fetchSurvey(record.id).catch(() => {});
}

async function saveDraft(record: Local, again = true): Promise<void> {
  const reply = await answered(await request('PUT', `${path(record.id)}/draft-answers`, { baseRev: record.rev, answers: record.answers, writtenAt: record.writtenAt }));
  if (reply.status === 200) {
    const { rev } = reply.data as { rev: number };
    // 보내는 동안 더 고친 문항은 다음에 다시 보낸다
    return change(record.id, (r) => ({ ...r, rev, dirty: r.dirty.filter((q) => canonical(r.answers[q] ?? null) !== canonical(record.answers[q] ?? null)) }));
  }
  const code = codeOf(reply);
  if (code === 'draft_outdated' && again) {
    // 다른 기기가 먼저 저장했다. 받아 합친 뒤 다시 보낸다
    await change(record.id, (r) => ({ ...r, rev: 0 }));
    await fetchSurvey(record.id);
    const next = await local(record.id);
    if (!next || next.error || next.submit) return;
    // 서버에 임시 저장본이 없으면 rev는 0 그대로다
    return saveDraft(next, false);
  }
  await change(record.id, (r) => ({ ...r, error: code }));
}

/** 보낼 것을 보낸다. 부르는 쪽(sync/scheduler.ts)이 세션의 주인을 먼저 확인한다. */
export async function flushSurveys(retry = false): Promise<void> {
  for (const record of await locals()) {
    if (record.submit) await submit(record);
    else if (!record.anonymous && record.dirty.length && (!record.error || retry) && record.error !== 'answered_elsewhere') await saveDraft(record);
  }
}

const messages: Record<string, string> = {
  survey_closed: '마감된 설문이라 제출하지 못했습니다.',
  response_mismatch: '다른 기기에서 먼저 제출해, 이 휴대폰의 답은 제출되지 않았습니다.',
  answered_elsewhere: '다른 기기에서 먼저 제출해, 이 휴대폰에서 고친 것은 제출되지 않았습니다.',
  account_inactive_new_content: '계정이 비활성화된 뒤에 쓴 답이라 받지 않았습니다. 운영자에게 알려 주세요.',
  unknown_survey: '설문 대상에서 빠졌거나 설문이 없어져 제출하지 못했습니다.',
  missing_required: '서버가 빠진 항목이 있다고 답했습니다. 확인하고 다시 제출해 주세요.'
};
export const rejection = (code: string) => messages[code] ?? `서버가 받지 않았습니다. (${code})`;
