/**
 * 서버와 비교한다. 서버의 새 값은 받아 넣고, 서버가 잃은 것(이전 시점으로 복구, 새로 만든 DB)은 다시 보내게 적는다.
 * 지키는 것: 아직 보내지 않은 입력은 덮지 않는다. 답을 바꿀 때는 이전 답을 알림에 남긴다. 휴대폰의 것을 지우지 않는다.
 */
import { unauthorized } from '../account/session';
import { unsavedAnswers } from '../screen/writes';
import { db, type Answer, type Evaluation } from '../storage/db';
import { canonical } from '../survey/canonical';
import { slot, type Survey } from '../survey/schema';
import { arrived, type Arrived } from './state.svelte';
import { submitKey, type Submission } from './submit';
import { addConflict, call, confirm, forget, getMeta, giveUp, key, photoTimeout, Rejected, setMeta, sha256, Transient, type Conflict, type Review } from './sync';

type ServerEvaluation = Omit<Evaluation, 'deleted' | 'lastStage' | 'lastQuestion'> & { lastStage: string | null; lastQuestion: string | null };
type ServerPhoto = { id: string; stageId: string; questionId: string; name: string; type: string; size: number; addedAt: number; sha256: string };
type Full = {
  evaluation: ServerEvaluation;
  answers: { stageId: string; questionId: string; value: unknown; serverRev: number; updatedAt: number }[];
  photos: ServerPhoto[];
  deletedPhotoIds: string[];
  /** 로그인 모드에만 있다 */
  review?: Review | null;
};
type Snapshot = { id: string; receivedAt: number; answers: { stageId: string; questionId: string; value: unknown }[]; photos: { id: string }[] };

async function fetchFull(id: string): Promise<Full> {
  const [data] = await call('GET', `/evaluations/${id}`);
  const full = data as Full;
  confirm(full.evaluation?.id === id && Array.isArray(full.answers) && Array.isArray(full.photos) && Array.isArray(full.deletedPhotoIds));
  return full;
}

const empty = (value: unknown) => value === undefined || value === null || value === '';

/** 답과 평가의 수정 시각. 휴대폰의 답을 하나라도 고쳤으면 true. */
async function mergeAnswers({ evaluation: server, answers }: Full): Promise<boolean> {
  const { id } = server;
  const changes: Arrived['changes'] = [];
  let changed = false;
  await db.transaction('rw', db.evaluations, db.answers, db.meta, async () => {
    const rows = await db.answers.where('evaluationId').equals(id).toArray();
    // 저장 중이거나 저장하지 못한 입력은 화면에만 있다. 그 문항은 건드리지 않는다.
    const unsaved = unsavedAnswers(id);
    const submission = await getMeta<Submission>(submitKey(id));
    // 제출이 거절돼 이용자가 정해야 하는 문항은 휴대폰의 답을 둔다
    const disputed = new Set((submission?.error?.code === 'revision_mismatch' ? submission.error.slots : undefined)?.map((s) => slot(s.stageId, s.questionId)));
    const theirs = new Map(answers.map((a) => [slot(a.stageId, a.questionId), a]));
    const local = new Set<string>();
    const update = async (row: Answer, patch: Partial<Answer>) => {
      changed = true;
      await db.answers.put({ ...row, ...patch });
    };
    for (const row of rows) {
      const name = slot(row.stageId, row.questionId);
      local.add(name);
      if (name in unsaved) continue;
      const found = theirs.get(name);
      const rev = found?.serverRev ?? 0;
      const rewound = rev < row.baseServerRev;
      if (row.localRev > row.ackedRev) {
        // 기준 번호는 올리지 않는다. 서버가 뒤처졌으면 0으로 낮춰, 다른 기기의 답을 덮으면 알게 한다.
        if (rewound) await update(row, { baseServerRev: 0 });
        continue;
      }
      const same = !!found && canonical(found.value) === canonical(row.value);
      if (!found || (rewound && !same)) {
        // 서버가 잃었다. 새 쓰기로 다시 보낸다(같은 localRev로 다른 값을 보내면 거절된다).
        await update(row, { localRev: row.localRev + 1, baseServerRev: 0, pulled: undefined });
      } else if (same) {
        if (found.serverRev !== row.baseServerRev) await update(row, { baseServerRev: found.serverRev, pulled: 1 });
      } else if (disputed.has(name)) {
        continue;
      } else {
        // 이미 '서버에 다른 답이 있다'고 알린 것은 이용자가 정할 때까지 그대로 둔다
        const told = await db.meta.where('key').startsWith(`sync:conflict:${JSON.stringify([id, row.stageId, row.questionId]).slice(0, -1)},`).toArray();
        const kept = told.some((e) => {
          const c = e.value as Conflict;
          return c.kind === 'overwritten' && canonical([c.value, c.mine]) === canonical([found.value, row.value]);
        });
        if (kept) continue;
        if (rev === row.baseServerRev) {
          await addConflict(id, row, `overwritten-${rev}`, 'overwritten', found.value, row.value);
          continue;
        }
        await update(row, { value: found.value, baseServerRev: rev, updatedAt: found.updatedAt, pulled: 1 });
        changes.push({ slot: name, before: row.value, after: found.value });
        if (!empty(row.value)) await addConflict(id, row, `pulled-${rev}`, 'pulled', found.value, row.value);
      }
    }
    for (const [name, a] of theirs) {
      if (local.has(name) || name in unsaved) continue;
      changed = true;
      await db.answers.add({ evaluationId: id, stageId: a.stageId, questionId: a.questionId, value: a.value, localRev: 1, ackedRev: 1, baseServerRev: a.serverRev, updatedAt: a.updatedAt, pulled: 1 });
      changes.push({ slot: name, before: undefined, after: a.value });
    }

    const evaluation = await db.evaluations.get(id);
    const sent = await getMeta<{ updatedAt?: number }>(key.evaluation(id));
    if (!evaluation || evaluation.deleted || !sent) return;
    if (server.updatedAt > evaluation.updatedAt && sent.updatedAt === evaluation.updatedAt) {
      await db.evaluations.put({ ...evaluation, updatedAt: server.updatedAt, lastStage: server.lastStage ?? undefined, lastQuestion: server.lastQuestion ?? undefined });
      await setMeta(key.evaluation(id), { updatedAt: server.updatedAt });
    } else if (sent.updatedAt !== undefined && server.updatedAt < sent.updatedAt) await setMeta(key.evaluation(id), {});
  });
  if (changes.length) arrived.value = { evaluationId: id, changes };
  return changed;
}

async function download(evaluationId: string, photo: ServerPhoto): Promise<void> {
  let response: Response, data: ArrayBuffer;
  try {
    response = await fetch(`/api/evaluations/${evaluationId}/photos/${photo.id}/content`, { cache: 'no-store', signal: AbortSignal.timeout(photoTimeout(photo.size)) });
    data = await response.arrayBuffer();
  } catch (e) {
    throw new Transient(String(e));
  }
  if (response.status === 401) {
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(data));
    } catch {}
    await unauthorized(401, body);
  }
  confirm(response.ok && data.byteLength === photo.size);
  confirm((await sha256(data)) === photo.sha256);
  const { id, stageId, questionId, name, type, size, addedAt } = photo;
  await db.transaction('rw', db.photos, db.files, db.meta, async () => {
    if (await db.photos.get(id)) return;
    await db.files.put({ id, data });
    await db.photos.add({ id, evaluationId, stageId, questionId, name, type, size, addedAt, deleted: 0, clean: 1 });
    await setMeta(key.photo(id), 'sent');
  });
}

async function mergePhotos({ evaluation: { id }, photos, deletedPhotoIds }: Full): Promise<void> {
  const theirs = new Set(photos.map((p) => p.id));
  const removed = new Set(deletedPhotoIds);
  await db.transaction('rw', db.photos, db.meta, async () => {
    for (const p of await db.photos.where('evaluationId').equals(id).toArray()) {
      const state = await getMeta<string>(key.photo(p.id));
      if (p.deleted) {
        // 서버에 사진이 되살아났다. 삭제를 다시 보낸다.
        if (state === 'deleted' && theirs.has(p.id)) await db.meta.delete(key.photo(p.id));
      } else if (removed.has(p.id)) {
        // 다른 기기에서 지웠다. 여기서는 남기고 알린다.
        await db.meta.delete(key.photo(p.id));
        await setMeta(key.blockPhoto(p.id), { code: 'deleted_elsewhere', deleted: 0 });
      } else if (state === 'sent' && !theirs.has(p.id)) await db.meta.delete(key.photo(p.id)); // 서버가 잃었다. 같은 바이트를 다시 보낸다.
    }
  });
  // 하나를 받지 못해도 나머지는 받는다
  let failed: unknown;
  for (const photo of photos) if (!(await db.photos.get(photo.id))) await download(id, photo).catch((e) => void (failed ??= e));
  if (failed) throw failed;
}

async function mergeSubmissions(id: string, submissions: Snapshot[], rewritten: boolean): Promise<void> {
  const latest = submissions.at(-1);
  await db.transaction('rw', db.meta, async () => {
    const now = (await getMeta<Submission>(submitKey(id))) ?? {};
    const has = (submission: string) => submissions.some((s) => s.id === submission);
    let { queued, done, error } = now;
    // 답의 번호를 고쳤으면, 서버가 받지 못한 제출 요청은 다시 만든다
    if (rewritten && queued?.request && !has(queued.id)) queued = { ...queued, request: undefined };
    if (done && !has(done.id)) {
      // 서버가 잃은 제출은 '제출 완료'로 두지 않는다
      done = undefined;
      error = { code: 'server_lost' };
    } else if (latest && !queued && error?.code !== 'server_lost' && (!done || latest.receivedAt > done.receivedAt)) {
      const answers = latest.answers.map(({ stageId, questionId, value }) => ({ stageId, questionId, value }));
      answers.sort((a, b) => (slot(a.stageId, a.questionId) < slot(b.stageId, b.questionId) ? -1 : 1));
      done = { id: latest.id, content: { answers, photos: latest.photos.map((p) => p.id).sort() }, receivedAt: latest.receivedAt };
      error = undefined;
    }
    const next = { queued, done, error };
    if (canonical(next) !== canonical(now)) await setMeta(submitKey(id), next);
  });
}

async function merge(full: Full): Promise<void> {
  const { id } = full.evaluation;
  const [data] = await call('GET', `/evaluations/${id}/submissions`);
  const { submissions } = data as { submissions?: Snapshot[] };
  confirm(Array.isArray(submissions));
  if (full.review !== undefined) {
    if (full.review) await setMeta(`sync:review:${id}`, full.review);
    else await db.meta.delete(`sync:review:${id}`);
  }
  const rewritten = await mergeAnswers(full);
  await mergeSubmissions(id, submissions!, rewritten);
  await mergePhotos(full);
}

/** 다른 기기에서 만든(또는 이 휴대폰에 없는) 평가 */
async function bring(id: string): Promise<void> {
  const full = await fetchFull(id);
  const { surveyId, surveyVersion, createdAt, updatedAt, lastStage, lastQuestion } = full.evaluation;
  let definition: Survey | undefined;
  if (!(await db.surveys.get([surveyId, surveyVersion]))) {
    const [data] = await call('GET', `/surveys/${encodeURIComponent(surveyId)}/versions/${surveyVersion}`);
    definition = data as Survey;
    confirm(definition.id === surveyId && definition.version === surveyVersion && Array.isArray(definition.stages));
  }
  await db.transaction('rw', db.surveys, db.evaluations, db.meta, async () => {
    if (definition && !(await db.surveys.get([surveyId, surveyVersion]))) await db.surveys.add(definition);
    if (await db.evaluations.get(id)) return;
    await db.evaluations.add({ id, surveyId, surveyVersion, createdAt, updatedAt, lastStage: lastStage ?? undefined, lastQuestion: lastQuestion ?? undefined, deleted: 0 });
    await setMeta(key.survey(surveyId, surveyVersion), true);
    await setMeta(key.evaluation(id), { updatedAt });
  });
  await merge(full);
}

async function compare(evaluation: Evaluation): Promise<void> {
  try {
    await merge(await fetchFull(evaluation.id));
  } catch (e) {
    if (!(e instanceof Rejected)) throw e;
    // 보낸 적이 있는데 서버에 없으면 잃은 것이다. 모두 다시 보내게 한다.
    if (e.code === 'unknown_evaluation') await forget(evaluation);
    else await giveUp(e, evaluation);
  }
}

/**
 * 한 평가의 실패가 다른 평가를 막지 않게 끝까지 해 보고, 실패가 있었으면 던진다.
 * 보내기가 비교를 기다리지 않게, 평가 사이마다 between을 부른다. 제출이 대기 중인 평가를 먼저 비교하며,
 * 그것들을 다 비교한 뒤에는 between(true)다(제출해도 된다).
 */
export async function pullOnce(between: (submit: boolean) => Promise<void> = async () => {}): Promise<void> {
  const [data] = await call('GET', '/evaluations');
  const { evaluations, deletedIds } = data as { evaluations?: ServerEvaluation[]; deletedIds?: string[] };
  confirm(Array.isArray(evaluations) && Array.isArray(deletedIds));
  const listed = new Set(evaluations!.map((e) => e.id));
  const deleted = new Set(deletedIds);
  const locals = await db.evaluations.toArray();
  const have = new Set(locals.map((e) => e.id));
  const queued = new Set<string>();
  for (const { id } of locals) if ((await getMeta<Submission>(submitKey(id)))?.queued) queued.add(id);
  locals.sort((a, b) => Number(queued.has(b.id)) - Number(queued.has(a.id)) || b.updatedAt - a.updatedAt);
  let failed: unknown, waiting = queued.size;
  const attempt = <T>(task: Promise<T>) => task.catch((e) => void (failed ??= e));
  for (const local of locals) {
    const { id } = local;
    await between(waiting === 0);
    if (queued.has(id)) waiting--;
    const sent = await getMeta<{ deleted?: true }>(key.evaluation(id));
    if (local.deleted) {
      // 지운 평가가 서버에 되살아났으면 삭제를 다시 보낸다
      if (sent?.deleted && listed.has(id)) await db.meta.delete(key.evaluation(id));
    } else if (await getMeta(key.gone(id))) continue;
    else if (deleted.has(id)) await setMeta(key.gone(id), true);
    else if (listed.has(id) || sent || (await db.answers.where('evaluationId').equals(id).filter((a) => a.ackedRev > 0).count())) await attempt(compare(local));
  }
  for (const id of listed) {
    if (have.has(id) || deleted.has(id)) continue;
    await between(true);
    await attempt(bring(id));
  }
  if (failed) throw failed;
}
