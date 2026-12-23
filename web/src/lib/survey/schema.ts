/** 문항 ID는 바꾸지 않는다. 순서가 바뀌어도 답이 따라가야 한다. */
export type Question = { id: string; type: 'rating' | 'long' | 'photo'; label: string; required: boolean };
export type Stage = { id: string; name: string; questions: Question[] };
export type Survey = { id: string; version: number; title: string; stages: Stage[] };

/** 화면에서 답·입력칸을 구분하는 키. 같은 문항 ID가 여러 구간에 있을 수 있다. */
export const slot = (stageId: string, questionId: string) => `${stageId}:${questionId}`;

/** 문항이 속한 구간. 구간을 함께 저장하기 전의 사진·위치 기록은 그 문항이 있는 첫 구간이다. */
export function stageFor(survey: Survey, questionId: string, stageId?: string): string {
  const has = (s: Stage) => s.questions.some((q) => q.id === questionId);
  return (survey.stages.find((s) => s.id === stageId && has(s)) ?? survey.stages.find(has))?.id ?? '';
}

export const scale = ['매우미흡', '미흡', '보통', '우수', '매우우수'];

/** 값은 화면 글자가 아닌 데이터로 저장한다. 점검불가를 켜도 점수는 남겨 둔다. */
export type Rating = { score: number | null; notApplicable: boolean; reason: string };

export const survey: Survey = {
  id: 'trial', version: 1, title: '저장 시험용 평가',
  stages: [
    { id: 'before', name: '출발 전', questions: [
      { id: 'before-uniform', type: 'rating', label: '지정 근무복 착용(청결, 단정)', required: true },
      { id: 'before-ontime', type: 'rating', label: '영접인사 시간 준수', required: true },
      { id: 'before-greet', type: 'rating', label: '인사(30도) 및 안내(바른자세, 적극성)', required: true },
      { id: 'before-note', type: 'long', label: '출발역 기타 의견', required: false }
    ] },
    { id: 'end', name: '마무리', questions: [
      { id: 'ticket-photo', type: 'photo', label: '승차권 사진 (최대 5장)', required: true },
      { id: 'opinion', type: 'long', label: '점검자 의견 (없으면 "의견 없음")', required: true }
    ] }
  ]
};
