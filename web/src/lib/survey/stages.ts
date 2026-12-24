/** 저장 방식과 화면을 모르는 순수 함수. 답은 slot(stageId, questionId) → 값이다. */
import { answerable, firstInstance, slot, stageFor, type Rating, type Stage, type Survey } from './schema';
import { ticketComplete, type Ticket } from './ticket';
import { invalidNote, isEmpty, wellFormed } from './values';

/**
 * 구간에 맞는 단계. 승차권에 답하기 전(undefined·null)에는 조건부 단계를 숨긴다. 숨은 단계의 답은 지우지 않는다.
 * 도중 하차역은 종착역 전에 내렸을 때만 보인다.
 * version 2 정의(repeatable)의 그 단계는 인스턴스 ID(stop-1)로 답했다. 저장한 답이 있으면 계속 보여주되 요구하지 않는다.
 */
export function visibleStages(survey: Survey, ticket: Ticket | undefined, answers: Record<string, unknown> = {}): Stage[] {
  return survey.stages.flatMap((definition) => {
    const stage = definition.repeatable ? { ...definition, id: firstInstance(definition.id) } : definition;
    switch (stage.when) {
      case 'boardedAtOrigin':
        return ticket?.boardedAtOrigin === true ? [stage] : [];
      case 'alightedAtTerminus':
        return ticket?.alightedAtTerminus === true ? [stage] : [];
      case 'intermediate': {
        if (ticket?.alightedAtTerminus === false) return [stage];
        const answered = definition.repeatable && Object.keys(answers).some((key) => key.startsWith(slot(stage.id, '')));
        return answered ? [{ ...stage, questions: stage.questions.map((q) => ({ ...q, required: false })) }] : [];
      }
      default:
        return [stage];
    }
  });
}

export type Missing = {
  stageId: string;
  questionId: string;
  stageName: string;
  label: string;
  /** reason: 점검불가를 골랐는데 사유가 없다. invalid: 답의 모양이 틀렸다(필수가 아니어도) */
  problem: 'empty' | 'reason' | 'invalid';
  /** invalid일 때 고치는 법 */
  note?: string;
};

/**
 * 보이는 단계에서 고쳐야 할 항목을 화면 순서대로. 필수 문항이 비었거나, 점검불가에 사유가 없거나, 적은 값의 모양이 틀린 것.
 * 서버의 제출 검사(server/app/validation.py)와 같아야 한다.
 * photos는 지우지 않은 사진(listPhotos의 결과)이다.
 */
export function missingItems(survey: Survey, answers: Record<string, unknown>, photos: readonly { stageId?: string; questionId: string }[]): Missing[] {
  const ticket = answers[slot('ticket', 'ticket')] as Ticket | undefined;
  return visibleStages(survey, ticket, answers).flatMap((stage) =>
    answerable(stage.questions).flatMap((q) => {
      const value = answers[slot(stage.id, q.id)];
      let problem: Missing['problem'] | undefined;
      if (q.type === 'photo') {
        if (q.required && !photos.some((p) => p.questionId === q.id && stageFor(survey, q.id, p.stageId) === stage.id)) problem = 'empty';
      } else if (q.type === 'ticket') {
        if (q.required && !ticketComplete(value as Ticket | undefined)) problem = 'empty';
      } else if (q.type === 'rating' && (value as Rating | null | undefined)?.notApplicable === true) {
        if (!(value as Rating).reason?.trim()) problem = 'reason';
      } else if (isEmpty(q.type, value)) {
        if (q.required) problem = 'empty';
      } else if (!wellFormed(q, value)) problem = 'invalid';
      return problem ? [{ stageId: stage.id, questionId: q.id, stageName: stage.name, label: q.label, problem, ...(problem === 'invalid' && { note: invalidNote(q, value) }) }] : [];
    })
  );
}
