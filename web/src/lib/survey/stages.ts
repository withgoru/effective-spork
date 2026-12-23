/** 저장 방식과 화면을 모르는 순수 함수. 답은 slot(stageId, questionId) → 값이다. */
import { firstInstance, slot, stageFor, type Rating, type Stage, type Survey } from './schema';
import { ticketComplete, type Ticket } from './ticket';

/** 도중 정차역 인스턴스 ID 목록(string[])을 저장하는 답의 자리. 화면에 보이는 문항은 아니다. */
export const STOPS = { stageId: 'stops', questionId: 'list' };

/** 목록에 새 정차역을 넣을 때의 ID. 지운 정차역의 ID를 다시 쓰지 않아 남은 답이 되살아나지 않는다. */
export const newStopId = () => `stop-${crypto.randomUUID()}`;

export function stopList(answers: Record<string, unknown>): string[] {
  const value = answers[slot(STOPS.stageId, STOPS.questionId)];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** id는 인스턴스 ID(답·사진의 stageId), baseId는 정의의 단계 ID. 반복하지 않는 단계는 둘이 같다. */
export type StageInstance = Stage & { baseId: string };

/**
 * 반복 단계를 인스턴스로 펼친다. 저장한 목록이 비어 있으면 첫 인스턴스 하나다.
 * 정차역을 더할 때는 여기서 나온 ID 전부에 newStopId()를 붙여 저장해야 첫 인스턴스의 답이 남는다.
 */
export function expandStages(survey: Survey, stops: readonly string[] = []): StageInstance[] {
  return survey.stages.flatMap((stage) => {
    if (!stage.repeatable) return [{ ...stage, baseId: stage.id }];
    const ids = stops.length ? stops : [firstInstance(stage.id)];
    return ids.map((id, i) => ({ ...stage, id, baseId: stage.id, name: ids.length > 1 ? `${stage.name} ${i + 1}` : stage.name }));
  });
}

/**
 * 구간에 맞는 단계. 승차권에 답하기 전(undefined·null)에는 조건부 단계를 숨긴다.
 * 도중 정차역은 도중역에서 타거나 내렸거나, 직접 추가했을(stops) 때 보인다.
 * 숨은 단계의 답은 지우지 않는다.
 */
export function visibleStages(survey: Survey, ticket: Ticket | undefined, stops: readonly string[] = []): StageInstance[] {
  return expandStages(survey, stops).filter((stage) => {
    switch (stage.when) {
      case 'boardedAtOrigin':
        return ticket?.boardedAtOrigin === true;
      case 'alightedAtTerminus':
        return ticket?.alightedAtTerminus === true;
      case 'intermediate':
        return stops.length > 0 || ticket?.boardedAtOrigin === false || ticket?.alightedAtTerminus === false;
      default:
        return true;
    }
  });
}

export type Missing = {
  stageId: string;
  questionId: string;
  stageName: string;
  label: string;
  /** reason: 점검불가를 골랐는데 사유가 없다 */
  problem: 'empty' | 'reason';
};

/**
 * 보이는 단계에서 빠진 항목을 화면 순서대로. 필수 문항이 비었거나, 점검불가에 사유가 없는 것.
 * photos는 지우지 않은 사진(listPhotos의 결과)이다.
 */
export function missingItems(survey: Survey, answers: Record<string, unknown>, photos: readonly { stageId?: string; questionId: string }[]): Missing[] {
  const ticket = answers[slot('ticket', 'ticket')] as Ticket | undefined;
  return visibleStages(survey, ticket, stopList(answers)).flatMap((stage) =>
    stage.questions.flatMap((q) => {
      const value = answers[slot(stage.id, q.id)];
      let problem: Missing['problem'] | undefined;
      if (q.type === 'rating') {
        const r = value as Rating | undefined;
        if (r?.notApplicable) problem = r.reason.trim() ? undefined : 'reason';
        else if (q.required && r?.score == null) problem = 'empty';
      } else if (q.required) {
        const filled =
          q.type === 'photo' ? photos.some((p) => p.questionId === q.id && stageFor(survey, q.id, p.stageId) === stage.id)
          : q.type === 'ticket' ? ticketComplete(value as Ticket | undefined)
          : typeof value === 'string' && !!value.trim();
        if (!filled) problem = 'empty';
      }
      return problem ? [{ stageId: stage.id, questionId: q.id, stageName: stage.name, label: q.label, problem }] : [];
    })
  );
}
