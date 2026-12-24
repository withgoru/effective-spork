/**
 * 제출. 누른 순간의 내용을 휴대폰(meta의 sync:submit:*)에 적어 두고, 답·사진이 모두 서버에 있음을
 * 확인한 뒤에 sync.ts가 보낸다. 서버가 확인하기 전에는 '제출 완료'라고 하지 않는다.
 */
import { db, type Answer, type Photo } from '../storage/db';
import { canonical } from '../survey/canonical';
import { answerable, slot, stageFor, type Survey } from '../survey/schema';
import { visibleStages } from '../survey/stages';
import type { Ticket } from '../survey/ticket';

export type Slot = { stageId: string; questionId: string };
/** 제출에 들어가는 내용. 숨은 단계의 답과 사진은 없다. */
export type Content = { answers: (Slot & { value: unknown })[]; photos: string[] };
export type Request = { deviceId: string; submittedAt: number; answers: (Slot & { serverRev: number; localRev: number })[]; photos: string[] };
export type Submission = {
  /** 보내야 하는 제출. request는 처음 보낼 때 만들고, 다시 보낼 때도 그대로 쓴다. */
  queued?: { id: string; submittedAt: number; content: Content; request?: Request };
  /** 서버가 확인한 마지막 제출 */
  done?: { id: string; content: Content; receivedAt: number };
  error?: { code: string; slots?: Slot[] };
};
export type SubmitStatus = {
  state: 'none' | 'queued' | 'done' | 'changed' | 'failed';
  code?: string;
  slots?: Slot[];
  /** 마지막으로 확인된 제출이 서버에 도착한 시각 */
  receivedAt?: number;
  /** 보내지 못한 답·사진이 있어 제출이 멈춰 있다 */
  blocked?: boolean;
};

export const submitKey = (evaluationId: string) => `sync:submit:${evaluationId}`;

export { canonical };

export function contentOf(survey: Survey, answers: readonly Answer[], photos: readonly Photo[]): Content {
  const ticket = answers.find((a) => a.stageId === 'ticket' && a.questionId === 'ticket')?.value as Ticket | undefined;
  // 저장한 답을 넘기지 않으면, 종착역에서 내린 평가의 version 2 도중 하차역(stop-1)은 빠진다
  const stages = new Map(visibleStages(survey, ticket).map((s) => [s.id, new Set(answerable(s.questions).map((q) => q.id))]));
  return {
    answers: answers
      .filter((a) => stages.get(a.stageId)?.has(a.questionId))
      .map(({ stageId, questionId, value }) => ({ stageId, questionId, value }))
      .sort((a, b) => (slot(a.stageId, a.questionId) < slot(b.stageId, b.questionId) ? -1 : 1)),
    photos: photos.filter((p) => !p.deleted && stages.has(stageFor(survey, p.questionId, p.stageId))).map((p) => p.id).sort()
  };
}

export const sameContent = (a: Content, b: Content) => canonical(a) === canonical(b);

export function submitStatus({ queued, done, error }: Submission, content: Content): SubmitStatus {
  const receivedAt = done?.receivedAt;
  if (queued) {
    // 아직 한 번도 보내지 않은 제출은, 내용을 고쳤으면 보내지 않는다(확인하지 않은 내용이다)
    return !queued.request && !sameContent(queued.content, content) ? { state: 'failed', code: 'changed', receivedAt } : { state: 'queued', receivedAt };
  }
  if (done && sameContent(done.content, content)) return { state: 'done', receivedAt };
  if (error) return { state: 'failed', ...error, receivedAt };
  return { state: done ? 'changed' : 'none', receivedAt };
}

/** 지금 저장돼 있는 제출 대상. surveys·evaluations·answers·photos를 읽는 트랜잭션 안에서도 부를 수 있다. */
export async function currentContent(evaluationId: string): Promise<Content | undefined> {
  const evaluation = await db.evaluations.get(evaluationId);
  if (!evaluation || evaluation.deleted) return;
  const [survey, answers, photos] = await Promise.all([
    db.surveys.get([evaluation.surveyId, evaluation.surveyVersion]),
    db.answers.where('evaluationId').equals(evaluationId).toArray(),
    db.photos.where('evaluationId').equals(evaluationId).toArray()
  ]);
  return survey && contentOf(survey, answers, photos);
}

/** 제출을 휴대폰에 적는다. 같은 내용이 이미 대기 중이면 그대로 둔다. */
export function requestSubmit(evaluationId: string): Promise<void> {
  return db.transaction('rw', [db.surveys, db.evaluations, db.answers, db.photos, db.meta], async () => {
    const content = await currentContent(evaluationId);
    if (!content) throw new Error('unknown evaluation');
    const key = submitKey(evaluationId);
    const { queued, done, error } = ((await db.meta.get(key))?.value ?? {}) as Submission;
    if (queued && sameContent(queued.content, content)) return;
    // 서버에 다른 답이 있어 거절됐는데 다시 제출한다면, 그 문항은 휴대폰의 답을 다시 보낸다
    for (const s of (error?.code === 'revision_mismatch' ? error.slots : undefined) ?? []) {
      await db.answers.where('[evaluationId+stageId+questionId]').equals([evaluationId, s.stageId, s.questionId]).modify((a) => void a.localRev++);
    }
    // 서버에서 받은 답은 이 기기가 보낸 기록이 없어 그대로는 제출할 수 없다. 지금 보이는 값을 한 번 보낸다.
    const included = new Set(content.answers.map((a) => slot(a.stageId, a.questionId)));
    await db.answers.where('evaluationId').equals(evaluationId).filter((a) => !!a.pulled && included.has(slot(a.stageId, a.questionId))).modify((a) => {
      a.localRev++;
      delete a.pulled;
    });
    await db.meta.put({ key, value: { queued: { id: crypto.randomUUID(), submittedAt: Date.now(), content }, done } satisfies Submission });
  });
}
