/** 검수 화면의 답 요약. 저장 방식과 화면을 모르는 순수 함수다. */
import { answerable, scale, slot, stageFor, type Question, type Rating, type Survey } from './schema';
import { visibleStages } from './stages';
import type { Ticket } from './ticket';
import { choiceText, isChoice } from './values';

export type Row = { label: string; text: string };
export type StageSummary = { id: string; name: string; rows: (Row & { key: string })[] };

const EMPTY = '입력 안 함';
const yesNo = (v: boolean | null | undefined) => (v === true ? '예' : v === false ? '아니요' : EMPTY);
const written = (v: unknown) => (typeof v === 'string' && v.trim()) || EMPTY;

/** 승차권 값 하나는 여러 줄로 풀어 보여준다 */
function ticketRows(t: Ticket | undefined): Row[] {
  return [
    { label: '점검일시', text: written(t?.inspectedAt).replace('T', ' ') },
    { label: '점검자', text: written(t?.inspector) },
    { label: '점검 구간', text: t?.from || t?.to ? `${written(t.from)}에서 ${written(t.to)}까지` : EMPTY },
    { label: '노선', text: written(t?.route) },
    { label: '열차 종류', text: written(t?.trainType) },
    { label: '열차번호', text: written(t?.trainNumber) },
    { label: '시발역에서 승차', text: yesNo(t?.boardedAtOrigin) },
    { label: '종착역에서 하차', text: yesNo(t?.alightedAtTerminus) }
  ];
}

function answerText(q: Question, value: unknown): string {
  if (isChoice(q.type)) return choiceText(q, value) || EMPTY;
  if (q.type === 'number' && typeof value === 'string') return written(value);
  if (q.type === 'number' || q.type === 'scale') return typeof value === 'number' ? String(value) : EMPTY;
  if (q.type !== 'rating') return written(value);
  const r = value as Rating | undefined;
  if (r?.notApplicable) return r.reason.trim() ? `점검불가 (이유: ${r.reason.trim()})` : '점검불가';
  return r?.score == null ? EMPTY : (scale[r.score - 1] ?? EMPTY);
}

/** 보이는 단계의 모든 답을 화면 순서대로. photos는 지우지 않은 사진이다. */
export function summarize(survey: Survey, answers: Record<string, unknown>, photos: readonly { stageId?: string; questionId: string }[]): StageSummary[] {
  const ticket = answers[slot('ticket', 'ticket')] as Ticket | undefined;
  return visibleStages(survey, ticket, answers).map((stage) => ({
    id: stage.id,
    name: stage.name,
    rows: answerable(stage.questions).flatMap((q) => {
      const key = slot(stage.id, q.id);
      if (q.type === 'ticket') return ticketRows(answers[key] as Ticket | undefined).map((row) => ({ ...row, key: `${key}:${row.label}` }));
      if (q.type !== 'photo') return [{ key, label: q.label, text: answerText(q, answers[key]) }];
      const count = photos.filter((p) => p.questionId === q.id && stageFor(survey, q.id, p.stageId) === stage.id).length;
      return [{ key, label: q.label, text: count ? `사진 ${count}장` : '사진 없음' }];
    })
  }));
}
