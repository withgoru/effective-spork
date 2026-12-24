/**
 * 휴대폰에 저장한 것을 server/API.md의 API로 보낸다. 저장소의 내용은 지우거나 고치지 않고,
 * "어디까지 보냈는지"만 적는다(답은 ackedRev·baseServerRev, 나머지는 meta의 sync:* 항목).
 * 서버가 받았다고 확인한 것만 보낸 것으로 적는다. 서버 값을 받아 오는 것은 pull.ts.
 */
import { unauthorized } from '../account/session';
import { readAccount } from '../account/store';
import { compressPhoto } from '../storage/compress';
import { db, ownerId, type Answer, type Evaluation, type Photo } from '../storage/db';
import { stageFor } from '../survey/schema';
import { canonical, contentOf, currentContent, sameContent, submitKey, submitStatus, type Slot, type Submission, type SubmitStatus } from './submit';

export type Problem = { key: string; evaluationId: string; code: string; stageId?: string; questionId?: string; photo?: boolean };
export type Conflict = { key: string; evaluationId: string; stageId: string; questionId: string; /** overwritten이면 value는 서버의 답, mine은 휴대폰의 답 */
  kind: 'displaced' | 'overwritten' | 'superseded' | 'pulled'; value: unknown; mine?: unknown; seen: boolean };
type Work = { evaluation: Evaluation; remove: boolean; put: boolean; answers: Answer[]; uploads: Photo[]; removals: Photo[]; submit?: string };
/** 관리자·운영자의 확정·불인정 */
export type Review = { status: 'confirmed' | 'rejected'; submissionId: string; reasonCode: string | null; reason: string | null; at: number };
export type Snapshot = { reviews: Map<string, Review>; total: number; pending: number; signature: string; work: Work[]; problems: Problem[]; conflicts: Conflict[]; submissions: Map<string, SubmitStatus> };

/** 나중에 같은 요청을 다시 보내면 될 수 있는 실패 */
export class Transient extends Error {}
/** 다시 로그인해야 보낼 수 있다. 아무것도 지우지 않는다. */
export class Unauthenticated extends Transient {}
/** 서버가 이 계정의 요청을 받지 않는다(403). 내용은 그대로 두고 나중에 다시 한다. */
export class Forbidden extends Transient {}
/** 같은 요청을 다시 보내도 소용없는 거절 */
export class Rejected extends Error {
  constructor(readonly status: number, readonly code: string, readonly slots?: Slot[]) {
    super(`${status} ${code}`);
  }
}

const MAX_BATCH = 200;
const MAX_BATCH_BYTES = 1_800_000; // 서버 한도는 2MB
const PERMANENT = [409, 410, 413, 415, 422];

export const key = {
  survey: (id: string, version: number) => `sync:survey:${id}:${version}`,
  evaluation: (id: string) => `sync:eval:${id}`,
  photo: (id: string) => `sync:photo:${id}`,
  gone: (evaluationId: string) => `sync:gone:${evaluationId}`,
  inflight: (evaluationId: string) => `sync:inflight:${evaluationId}`,
  blockEvaluation: (id: string) => `sync:block:eval:${id}`,
  blockPhoto: (id: string) => `sync:block:photo:${id}`,
  blockAnswer: (a: { evaluationId: string; stageId: string; questionId: string }) => `sync:block:answer:${JSON.stringify([a.evaluationId, a.stageId, a.questionId])}`
};

export const setMeta = (k: string, value: unknown) => db.meta.put({ key: k, value });
export const getMeta = async <T>(k: string) => (await db.meta.get(k))?.value as T | undefined;

/** 보낼 것과 보내지 못한 것. 한 시점으로 읽는다. */
export function inspect(): Promise<Snapshot> {
  return db.transaction('r', [db.surveys, db.evaluations, db.answers, db.photos, db.meta], async () => {
    const [evaluations, answers, photos, entries] = await Promise.all([
      db.evaluations.toArray(), db.answers.toArray(), db.photos.toArray(), db.meta.where('key').startsWith('sync:').toArray()
    ]);
    const meta = new Map(entries.map((e) => [e.key, e.value]));
    const work: Work[] = [], problems: Problem[] = [], signature: string[] = [];
    let pending = 0;
    const submissions = new Map<string, SubmitStatus>();
    for (const evaluation of evaluations) {
      const { id } = evaluation;
      const sent = meta.get(key.evaluation(id)) as { updatedAt?: number; deleted?: true } | undefined;
      if (sent?.deleted) continue;
      const submission = meta.get(submitKey(id)) as Submission | undefined;
      if (submission && !evaluation.deleted) {
        const survey = await db.surveys.get([evaluation.surveyId, evaluation.surveyVersion]);
        if (survey) {
          const status = meta.has(key.gone(id)) ? ({ state: 'failed', code: 'evaluation_deleted' } as const)
            : submitStatus(submission, contentOf(survey, answers.filter((a) => a.evaluationId === id), photos.filter((p) => p.evaluationId === id)));
          submissions.set(id, status);
        }
      }
      if (meta.has(key.gone(id))) {
        problems.push({ key: key.gone(id), evaluationId: id, code: 'evaluation_deleted' });
        continue;
      }
      const block = meta.get(key.blockEvaluation(id)) as { code: string } | undefined;
      if (block) {
        const status = submissions.get(id);
        if (status?.state === 'queued') status.blocked = true;
        problems.push({ key: key.blockEvaluation(id), evaluationId: id, code: block.code });
        continue;
      }
      const item: Work = { evaluation, remove: !!evaluation.deleted, put: false, answers: [], uploads: [], removals: [] };
      const troubles = problems.length;
      if (!item.remove) {
        item.put = sent?.updatedAt !== evaluation.updatedAt;
        for (const a of answers) {
          if (a.evaluationId !== id || a.localRev <= a.ackedRev) continue;
          const k = key.blockAnswer(a);
          const rejected = meta.get(k) as { code: string; localRev: number } | undefined;
          // 거절된 뒤에 답을 고쳤으면(localRev가 올랐으면) 다시 보낸다
          if (rejected?.localRev === a.localRev) problems.push({ key: k, evaluationId: id, stageId: a.stageId, questionId: a.questionId, code: rejected.code });
          else item.answers.push(a);
        }
        for (const p of photos) {
          if (p.evaluationId !== id) continue;
          const state = meta.get(key.photo(p.id));
          if (state === 'deleted' || (!p.deleted && state === 'sent')) continue;
          const rejected = meta.get(key.blockPhoto(p.id)) as { code: string; deleted: 0 | 1 } | undefined;
          // 올리기가 거절된 사진을 지웠다면 삭제는 보낸다
          if (rejected && rejected.deleted === p.deleted) {
            problems.push({ key: key.blockPhoto(p.id), evaluationId: id, stageId: p.stageId, questionId: p.questionId, photo: true, code: rejected.code });
          } else (p.deleted ? item.removals : item.uploads).push(p);
        }
      }
      // 보내지 못한 답·사진이 있으면 제출은 기다린다
      if (!item.remove && submission?.queued) {
        const status = submissions.get(id);
        if (problems.length === troubles) item.submit = submission.queued.id;
        else if (status?.state === 'queued') status.blocked = true;
      }
      const count = (item.remove || item.put ? 1 : 0) + item.answers.length + item.uploads.length + item.removals.length + (item.submit ? 1 : 0);
      // 보낼 것은 없어도 확인하지 못한 충돌이 있으면 할 일이 남았다
      if (!count && (item.remove || !meta.has(key.inflight(id)))) continue;
      pending += count;
      signature.push(`${item.submit ?? ''}:${id}:${evaluation.updatedAt}:${item.remove}:${item.answers.map((a) => a.localRev)}:${item.uploads.map((p) => p.id)}:${item.removals.map((p) => p.id)}`);
      work.push(item);
    }
    const conflicts = entries.filter((e) => e.key.startsWith('sync:conflict:')).map((e) => ({ ...(e.value as Omit<Conflict, 'key'>), key: e.key })).filter((c) => !c.seen);
    const reviews = new Map(entries.filter((e) => e.key.startsWith('sync:review:')).map((e) => [e.key.slice('sync:review:'.length), e.value as Review]));
    return { reviews, total: evaluations.filter((e) => !e.deleted).length, pending, signature: signature.join('|'), work, problems, conflicts, submissions };
  });
}

/** 이용자가 충돌 알림을 확인했다. 다시 알리지 않도록 지우지 않고 표시만 한다. */
export async function markSeen(k: string): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const value = await getMeta<Omit<Conflict, 'key'>>(k);
    if (value) await setMeta(k, { ...value, seen: true });
  });
}

export function deviceId(): Promise<string> {
  return db.transaction('rw', db.meta, async () => {
    const old = await getMeta<string>('deviceId');
    if (old) return old;
    const id = crypto.randomUUID();
    await db.meta.add({ key: 'deviceId', value: id });
    return id;
  });
}

let doubt = false;
/** 보내다가 서버가 이 휴대폰이 아는 것보다 뒤처진 것을 봤다(복구 등). 다시 비교해야 한다. 읽으면 지워진다. */
export function takeDoubt(): boolean {
  const found = doubt;
  doubt = false;
  return found;
}

/** 2xx면 [본문, 상태] */
export async function call(method: string, path: string, body?: BodyInit, type = 'application/json', timeout = 30_000): Promise<[unknown, number]> {
  // 다른 창에서 계정이 바뀌었으면 이 창의 내용을 보내지 않는다
  if (readAccount()?.userId !== ownerId) throw new Transient('account changed');
  let response: Response, text: string;
  const headers: Record<string, string> = method === 'GET' ? {} : { 'x-ktx-request': '1' };
  if (body !== undefined) headers['content-type'] = type;
  try {
    response = await fetch(`/api${path}`, { method, body, headers, cache: 'no-store', signal: AbortSignal.timeout(timeout) });
    text = await response.text();
  } catch (e) {
    throw new Transient(String(e));
  }
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (response.ok) {
    if (method === 'DELETE' ? response.status !== 204 : !data) throw new Transient(`unexpected ${response.status}`);
    return [data, response.status];
  }
  if (response.status === 401) {
    // 같은 휴대폰을 쓰던 다른 계정의 삭제 지시도 여기로 온다. 따른 뒤에는 곧 다시 보낸다.
    if (await unauthorized(401, data)) throw new Transient('wipe');
    throw new Unauthenticated('401');
  }
  const { code, answers, items } = (data as { detail?: { code?: string; answers?: Slot[]; items?: Slot[] } } | undefined)?.detail ?? {};
  if (response.status === 403) throw new Forbidden(code ?? '403');
  const slots = answers ?? items?.map(({ stageId, questionId }) => ({ stageId, questionId }));
  if (PERMANENT.includes(response.status) || code === 'unknown_photo' || code === 'unknown_evaluation') throw new Rejected(response.status, code ?? String(response.status), slots);
  throw new Transient(`${response.status}`);
}

/** 2xx여도 보낸 것에 대한 답이 아니면(로그인 화면 등) 보낸 것으로 적지 않는다. */
export function confirm(ok: boolean): asserts ok {
  if (!ok) throw new Transient('unexpected response');
}

/**
 * 서버가 이 평가를 잃었다(개발 DB를 새로 만든 때 등). 보냈다는 기록을 지워 답과 사진을 모두 다시 보낸다.
 * 휴대폰의 내용은 그대로다. sentUpdatedAt을 주면 평가 자체는 방금 다시 보낸 것으로 적는다.
 */
export function forget(evaluation: Evaluation, sentUpdatedAt?: number): Promise<void> {
  const { id } = evaluation;
  return db.transaction('rw', db.answers, db.photos, db.meta, async () => {
    await db.answers.where('evaluationId').equals(id).modify({ ackedRev: 0, baseServerRev: 0 });
    const photos = await db.photos.where('evaluationId').equals(id).primaryKeys();
    await db.meta.bulkDelete([...photos.map((p) => key.photo(p as string)), key.inflight(id), key.evaluation(id)]);
    // 서버의 제출본도 함께 잃었다. '제출 완료'로 남기지 않는다.
    const submission = await getMeta<Submission>(submitKey(id));
    if (submission) {
      const { queued, done, error } = submission;
      await setMeta(submitKey(id), { queued: queued && { ...queued, request: undefined }, error: done ? { code: 'server_lost' } : error });
    }
    if (sentUpdatedAt === undefined) await db.meta.delete(key.survey(evaluation.surveyId, evaluation.surveyVersion));
    else await setMeta(key.evaluation(id), { updatedAt: sentUpdatedAt });
  });
}

/** 거절을 받아 평가 전체에 대한 것은 적어 두고, 다시 시도할 것은 Transient로 바꾼다. 처리했으면 true. */
export async function giveUp(e: unknown, evaluation: Evaluation): Promise<boolean> {
  if (!(e instanceof Rejected)) return false;
  if (e.code === 'unknown_evaluation' || e.code === 'unknown_survey') {
    await forget(evaluation);
    throw new Transient(e.code);
  }
  if (e.code === 'evaluation_deleted') await setMeta(key.gone(evaluation.id), true);
  else await setMeta(key.blockEvaluation(evaluation.id), { code: e.code });
  return true;
}

/** 보냈던 평가를 서버가 새로 만들었으면(잃었던 것이다) 기록을 지우고 true */
async function sendEvaluation(evaluation: Evaluation): Promise<boolean> {
  const { id, surveyId, surveyVersion, createdAt, updatedAt, lastStage, lastQuestion } = evaluation;
  const surveyKey = key.survey(surveyId, surveyVersion);
  if (!(await getMeta(surveyKey))) {
    const survey = await db.surveys.get([surveyId, surveyVersion]);
    if (!survey) throw new Rejected(422, 'missing_definition');
    const [data] = await call('PUT', `/surveys/${encodeURIComponent(surveyId)}/versions/${surveyVersion}`, JSON.stringify(survey));
    const stored = data as { id?: string; version?: number };
    confirm(stored.id === surveyId && stored.version === surveyVersion);
    await setMeta(surveyKey, true);
  }
  const body = { surveyId, surveyVersion, createdAt, updatedAt, lastStage: lastStage ?? null, lastQuestion: lastQuestion ?? null };
  const [data, status] = await call('PUT', `/evaluations/${id}`, JSON.stringify(body));
  confirm((data as { id?: string }).id === id);
  if (status === 201 && (await getMeta(key.evaluation(id)))) {
    await forget(evaluation, updatedAt);
    return true;
  }
  await setMeta(key.evaluation(id), { updatedAt });
  return false;
}

type Result = { stageId: string; questionId: string; localRev: number; serverRev: number; status: string; displaced: { value: unknown } | null };
type Full = {
  answers?: { stageId: string; questionId: string; value: unknown; serverRev: number }[];
  conflicts?: { stageId: string; questionId: string; serverRev: number; deviceId: string; displaced: { value: unknown } }[];
};

/** 이미 적은 충돌(본 것 포함)은 다시 적지 않는다. 서버를 새로 만들면 번호가 겹칠 수 있어 값도 본다. */
export async function addConflict(evaluationId: string, c: { stageId: string; questionId: string }, rev: number | string, kind: Conflict['kind'], value: unknown, mine?: unknown) {
  const k = `sync:conflict:${JSON.stringify([evaluationId, c.stageId, c.questionId, rev])}`;
  const old = await getMeta<Conflict>(k);
  if (old && canonical([old.value, old.mine]) === canonical([value, mine])) return;
  await setMeta(k, { evaluationId, stageId: c.stageId, questionId: c.questionId, kind, value, mine, seen: false });
}

/** 확인받은 개정 번호까지만 올린다. 보내는 동안 고친 답은 localRev가 커서 다음에 다시 간다. */
function acknowledge(sent: Answer[], results: Result[], lost: boolean): Promise<void> {
  return db.transaction('rw', db.answers, db.meta, async () => {
    for (const [i, a] of sent.entries()) {
      const r = results[i];
      const id: [string, string, string] = [a.evaluationId, a.stageId, a.questionId];
      const row = await db.answers.get(id);
      if (!row) continue;
      // 보낸 기준보다 작은 번호는 서버가 이전 시점으로 돌아갔다는 뜻이다. 큰 쪽을 남기면 제출이 계속 거절된다.
      const rewound = r.status !== 'superseded' && r.serverRev < a.baseServerRev;
      if (rewound) doubt = true;
      await db.answers.update(id, { ackedRev: Math.max(row.ackedRev, a.localRev), baseServerRev: rewound ? r.serverRev : Math.max(row.baseServerRev, r.serverRev) });
      await db.meta.delete(key.blockAnswer(a));
      // 응답을 잃은 적이 있으면 이 결과는 옛것일 수 있다. 지금 상태를 GET으로 보고 알린다.
      if (r.displaced && !lost) await addConflict(a.evaluationId, a, r.serverRev, 'displaced', r.displaced.value);
      // 그사이 더 고쳐 다시 보낼 답은 알리지 않는다
      if (r.status === 'superseded' && row.localRev === a.localRev) await addConflict(a.evaluationId, a, `superseded-${a.localRev}`, 'superseded', row.value);
    }
  });
}

/** 묶음이 거절되면 반으로 나눠, 문제의 답만 남기고 나머지는 보낸다. */
async function sendBatch(evaluation: Evaluation, device: string, batch: Answer[], lost: boolean): Promise<void> {
  const answers = batch.map((a) => ({ stageId: a.stageId, questionId: a.questionId, value: a.value, localRev: a.localRev, baseServerRev: a.baseServerRev, updatedAt: a.updatedAt }));
  try {
    const [data] = await call('PUT', `/evaluations/${evaluation.id}/answers`, JSON.stringify({ deviceId: device, answers }));
    const { results } = data as { results?: Result[] };
    confirm(
      Array.isArray(results) && results.length === batch.length &&
      batch.every((a, i) => results[i].stageId === a.stageId && results[i].questionId === a.questionId && results[i].localRev === a.localRev && Number.isInteger(results[i].serverRev))
    );
    await acknowledge(batch, results, lost);
  } catch (e) {
    if (!(e instanceof Rejected) || e.status === 410 || e.status === 404) throw e;
    if (batch.length === 1) return void (await setMeta(key.blockAnswer(batch[0]), { code: e.code, localRev: batch[0].localRev }));
    const half = Math.ceil(batch.length / 2);
    await sendBatch(evaluation, device, batch.slice(0, half), lost);
    await sendBatch(evaluation, device, batch.slice(half), lost);
  }
}

export function batches(rows: Answer[]): Answer[][] {
  const all: Answer[][] = [];
  let size = 0;
  for (const row of rows) {
    const bytes = new TextEncoder().encode(JSON.stringify(row)).length;
    if (!all.length || all.at(-1)!.length >= MAX_BATCH || size + bytes > MAX_BATCH_BYTES) {
      all.push([]);
      size = 0;
    }
    all.at(-1)!.push(row);
    size += bytes;
  }
  return all;
}

/**
 * 충돌이 있었던 문항을 지금 값으로 판단한다. 서버의 답이 휴대폰과 다르면 다른 기기의 답이 남은 것이고,
 * 같으면 이 기기가 덮은 것만 알린다.
 */
async function checkConflicts(id: string, device: string): Promise<void> {
  const [data] = await call('GET', `/evaluations/${id}`);
  const { answers, conflicts } = data as Full;
  confirm(Array.isArray(answers) && Array.isArray(conflicts));
  await db.transaction('rw', db.answers, db.meta, async () => {
    for (const c of conflicts!) {
      const row = await db.answers.get([id, c.stageId, c.questionId]);
      const server = answers!.find((a) => a.stageId === c.stageId && a.questionId === c.questionId);
      // 아직 안 보낸(또는 거절된) 답은 서버와 다른 것이 당연하다
      if (row && server && row.localRev <= row.ackedRev && canonical(row.value) !== canonical(server.value)) {
        await addConflict(id, c, `overwritten-${server.serverRev}`, 'overwritten', server.value, row.value);
      } else if (c.deviceId === device) await addConflict(id, c, c.serverRev, 'displaced', c.displaced.value);
    }
  });
}

async function sendAnswers(evaluation: Evaluation, device: string, rows: Answer[]): Promise<void> {
  const { id } = evaluation;
  // 응답을 잃은(실패, 앱 종료) 적이 있으면 결과만으로는 알 수 없어 GET으로 확인한다
  const lost = !!(await getMeta(key.inflight(id)));
  if (!rows.length && !lost) return;
  await setMeta(key.inflight(id), true);
  for (const batch of batches(rows)) await sendBatch(evaluation, device, batch, lost);
  if (lost) await checkConflicts(id, device);
  await db.meta.delete(key.inflight(id));
}

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
/** 브라우저가 형식을 알려주지 않은 파일(HEIC 등)은 앞부분을 보고 정한다. 바이트는 바꾸지 않는다. */
function typeOf(type: string, data: ArrayBuffer): string {
  if (TYPES.includes(type)) return type;
  const head = String.fromCharCode(...new Uint8Array(data.slice(0, 12)));
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  if (head.slice(4, 8) === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1'].includes(head.slice(8))) return 'image/heic';
  return type || 'application/octet-stream';
}

/** 느린 열차 통신(초당 20KB)에서도 끝날 만큼 크기에 맞춰 기다린다. */
export const photoTimeout = (bytes: number) => 60_000 + Math.ceil(bytes / 20_000) * 1000;

/** 저장해 둔 바이트를 그대로 보낸다. 다시 보내도 같은 바이트다. */
async function uploadPhoto(photo: Photo): Promise<void> {
  const [row, file, evaluation] = await Promise.all([db.photos.get(photo.id), db.files.get(photo.id), db.evaluations.get(photo.evaluationId)]);
  if (!row || row.deleted || !evaluation) return; // 그사이 지웠다
  if (!file) throw new Rejected(422, 'missing_file');
  // 압축본을 저장하기 전에는 보내지 않는다. 원본에는 위치정보가 있을 수 있다.
  // 이 표시가 생기기 전에 저장한 사진도 여기서 압축한다
  if (!row.clean) {
    if (!(await compressPhoto(row.id))) throw new Rejected(422, 'unreadable_photo');
    return uploadPhoto(photo);
  }
  let stageId = row.stageId;
  if (!stageId) {
    const survey = await db.surveys.get([evaluation.surveyId, evaluation.surveyVersion]);
    stageId = survey ? stageFor(survey, row.questionId) : '';
  }
  const query = new URLSearchParams({ stageId, questionId: row.questionId, addedAt: String(row.addedAt), name: row.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 255) });
  try {
    const [data] = await call('PUT', `/evaluations/${row.evaluationId}/photos/${row.id}?${query}`, file.data, typeOf(row.type, file.data), photoTimeout(file.data.byteLength));
    const stored = data as { id?: string; size?: number };
    confirm(stored.id === row.id && stored.size === file.data.byteLength);
  } catch (e) {
    // 압축하기 전의 원본을 이미 받았는데 응답을 잃었던 경우
    if (!(e instanceof Rejected && e.code === 'photo_mismatch' && file.original && (await holds(row.evaluationId, row.id, file.original)))) throw e;
  }
  await received(row.id);
}

/** 서버가 받았다고 확인했다. 이제 원본을 지운다. */
function received(id: string): Promise<void> {
  return db.transaction('rw', db.files, db.meta, async () => {
    await setMeta(key.photo(id), 'sent');
    await db.files.where('id').equals(id).modify((file) => void delete file.original);
  });
}

export async function sha256(data: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function holds(evaluationId: string, photoId: string, data: ArrayBuffer): Promise<boolean> {
  const [full] = await call('GET', `/evaluations/${evaluationId}`);
  const hash = await sha256(data);
  return !!(full as { photos?: { id: string; sha256: string }[] }).photos?.some((p) => p.id === photoId && p.sha256 === hash);
}

/** 평가 하나의 삭제, 또는 설문 정의 → 평가 → 답. 서버에 평가가 있어 사진을 보낼 수 있으면 'photos', 처음부터 다시 보내야 하면 'again'. */
async function sendText({ evaluation, remove, put, answers }: Work, device: string): Promise<'photos' | 'again' | undefined> {
  try {
    if (remove) {
      await call('DELETE', `/evaluations/${evaluation.id}`);
      await setMeta(key.evaluation(evaluation.id), { deleted: true });
      return;
    }
    if (put && (await sendEvaluation(evaluation))) return 'again';
    await sendAnswers(evaluation, device, answers);
    return 'photos';
  } catch (e) {
    if (await giveUp(e, evaluation)) return;
    throw e;
  }
}

async function sendPhotos({ evaluation, uploads, removals }: Work): Promise<void> {
  // 지우기를 먼저 보내야 서버의 사진 수 한도에 걸리지 않는다
  for (const photo of [...removals, ...uploads]) {
    try {
      if (photo.deleted) {
        await call('DELETE', `/evaluations/${evaluation.id}/photos/${photo.id}`);
        await setMeta(key.photo(photo.id), 'deleted');
      } else await uploadPhoto(photo);
    } catch (e) {
      if (e instanceof Rejected && e.code !== 'evaluation_deleted' && e.code !== 'unknown_evaluation') await setMeta(key.blockPhoto(photo.id), { code: e.code, deleted: photo.deleted });
      else if (await giveUp(e, evaluation)) return;
      else throw e;
    }
  }
}

/** 처음 보낼 때 만든 요청을 적어 둔다. 답·사진이 아직 다 확인되지 않았으면 undefined. */
function prepare(id: string, device: string): Promise<Submission['queued']> {
  return db.transaction('rw', [db.surveys, db.evaluations, db.answers, db.photos, db.meta], async () => {
    const submission = await getMeta<Submission>(submitKey(id));
    const queued = submission?.queued;
    if (!queued || queued.request) return queued;
    const content = await currentContent(id);
    if (!content) return;
    if (!sameContent(content, queued.content)) {
      await setMeta(submitKey(id), { done: submission.done, error: { code: 'changed' } });
      return;
    }
    const rows = await db.answers.where('evaluationId').equals(id).toArray();
    if (rows.some((a) => a.localRev > a.ackedRev)) return;
    for (const p of await db.photos.where('evaluationId').equals(id).toArray()) {
      if ((await getMeta(key.photo(p.id))) !== (p.deleted ? 'deleted' : 'sent')) return;
    }
    queued.request = {
      deviceId: device,
      submittedAt: queued.submittedAt,
      answers: content.answers.map(({ stageId, questionId }) => {
        const row = rows.find((a) => a.stageId === stageId && a.questionId === questionId)!;
        return { stageId, questionId, serverRev: row.baseServerRev, localRev: row.localRev };
      }),
      photos: content.photos
    };
    await setMeta(submitKey(id), submission);
    return queued;
  });
}

/** 대기 중인 제출을 보낸다. 같은 ID와 요청을 다시 보내므로 응답을 잃어도 제출본은 하나다. */
async function sendSubmission(evaluation: Evaluation, device: string): Promise<void> {
  const { id } = evaluation;
  if ((await getMeta(key.gone(id))) || (await getMeta(key.blockEvaluation(id)))) return;
  const queued = await prepare(id, device);
  if (!queued?.request) return;
  try {
    const [data] = await call('PUT', `/evaluations/${id}/submissions/${queued.id}`, JSON.stringify(queued.request));
    const { id: stored, receivedAt } = data as { id?: string; receivedAt?: number };
    confirm(stored === queued.id && Number.isInteger(receivedAt));
    await db.transaction('rw', db.meta, async () => {
      const now = (await getMeta<Submission>(submitKey(id))) ?? {};
      // 그사이 다시 제출을 눌렀으면 그 제출은 계속 기다린다
      await setMeta(submitKey(id), { queued: now.queued?.id === queued.id ? undefined : now.queued, done: { id: queued.id, content: queued.content, receivedAt } });
    });
  } catch (e) {
    if (e instanceof Rejected && e.code === 'missing_photo') doubt = true;
    if (!(e instanceof Rejected) || e.status === 410 || e.status === 404) {
      if (await giveUp(e, evaluation)) return;
      throw e;
    }
    await db.transaction('rw', [db.surveys, db.evaluations, db.answers, db.photos, db.meta], async () => {
      const now = await getMeta<Submission>(submitKey(id));
      if (now?.queued?.id !== queued.id) return;
      const content = await currentContent(id);
      const changed = !content || !sameContent(content, queued.content);
      await setMeta(submitKey(id), { done: now.done, error: changed ? { code: 'changed' } : { code: e.code, slots: e.slots } });
    });
  }
}

/** 거절당한 것을 다시 보내 본다. 서버에서 삭제된 평가는 다시 보내지 않는다. */
export async function unblock(): Promise<void> {
  await db.meta.where('key').startsWith('sync:block:').delete();
}

/** 지금 보낼 것을 한 번 보낸다. 연결 문제면 Transient를 던진다. submit이 false면 제출은 남겨 둔다. */
export async function syncOnce({ submit = true, mayRepeat = true } = {}): Promise<void> {
  const { work } = await inspect();
  if (!work.length) return;
  const device = await deviceId();
  // 한 곳의 실패가 다른 평가를 막지 않게 끝까지 보내 보고, 답을 사진보다 먼저 모두 보낸다
  let failed: unknown;
  const attempt = <T>(task: Promise<T>) => task.catch((e) => void (failed ??= e));
  const ready: Work[] = [];
  let again = false;
  for (const item of work) {
    const next = await attempt(sendText(item, device));
    if (next === 'photos') ready.push(item);
    else if (next === 'again') again = true;
  }
  for (const item of ready) await attempt(sendPhotos(item).then(() => (submit ? sendSubmission(item.evaluation, device) : undefined)));
  // 서버가 잃은 평가는 되돌린 기록으로 다시 읽어 이어서 보낸다
  if (again && mayRepeat) await attempt(syncOnce({ submit, mayRepeat: false }));
  if (failed) throw failed;
}
