import { SERVICE_NAME } from '../name';

/** 문항 ID는 바꾸지 않는다. 순서가 바뀌어도 답이 따라가야 한다. */
/** 선택지와 평가 묶음의 항목 */
export type Entry = { id: string; label: string };
export type QuestionType = 'rating' | 'short' | 'long' | 'photo' | 'ticket' | 'number' | 'date' | 'time' | 'single' | 'multi' | 'dropdown' | 'scale' | 'group' | 'info';
/** server/API.md '설문 정의 형식'. 유형마다 쓰는 필드가 다르다. */
export type Question = {
  id: string; type: QuestionType; label: string; required: boolean; hint?: string; sensitive?: boolean;
  options?: Entry[]; other?: boolean;
  min?: number; max?: number; minLabel?: string; maxLabel?: string;
  items?: Entry[];
  /** info의 내용 */
  text?: string;
};
/** 단계를 보여주는 조건. 없으면 항상(version 1 정의에는 없다). */
export type Condition = 'always' | 'boardedAtOrigin' | 'alightedAtTerminus' | 'intermediate';
/** repeatable은 version 2 정의에만 있다. 그 단계의 답과 사진의 stageId는 인스턴스 ID(stop-1)다. */
export type Stage = { id: string; name: string; when?: Condition; repeatable?: boolean; questions: Question[] };
export type Survey = { id: string; version: number; title: string; description?: string; stages: Stage[] };

/** 답이 저장되는 단위. 평가 묶음은 항목마다 평가 하나(답의 문항 ID = 항목 ID)이고, 안내문은 답이 없다. */
export function answerable(questions: readonly Question[]): Question[] {
  return questions.flatMap((q) =>
    q.type === 'group' ? (q.items ?? []).map((item): Question => ({ id: item.id, type: 'rating', label: `${q.label} - ${item.label}`, required: q.required }))
    : q.type === 'info' ? []
    : [q]
  );
}

/** 화면에서 답·입력칸을 구분하는 키. 같은 문항 ID가 여러 구간에 있을 수 있다. */
export const slot = (stageId: string, questionId: string) => `${stageId}:${questionId}`;

/** 인스턴스 ID(`stop-…`)나 단계 ID가 가리키는 단계 정의 */
export function stageOf(survey: Survey, stageId: string): Stage | undefined {
  return survey.stages.find((s) => s.id === stageId) ?? survey.stages.find((s) => s.repeatable && stageId.startsWith(`${s.id}-`));
}

/** version 2의 반복 단계에 답한 인스턴스 ID */
export const firstInstance = (stageId: string) => `${stageId}-1`;

/** 문항이 속한 구간(인스턴스). 구간을 함께 저장하기 전의 사진·위치 기록은 그 문항이 있는 첫 구간이다. */
export function stageFor(survey: Survey, questionId: string, stageId?: string): string {
  const has = (s: Stage | undefined) => !!s && answerable(s.questions).some((q) => q.id === questionId);
  if (stageId && has(stageOf(survey, stageId))) return stageId;
  const first = survey.stages.find(has);
  return !first ? '' : first.repeatable ? firstInstance(first.id) : first.id;
}

export const scale = ['매우미흡', '미흡', '보통', '우수', '매우우수'];

/** 저장한 답이 가리키는 단계와 문항 */
export function findQuestion(survey: Survey, stageId: string, questionId: string): { stage: Stage; question: Question } | undefined {
  const stage = stageOf(survey, stageId);
  const question = stage && answerable(stage.questions).find((q) => q.id === questionId);
  return question && { stage: stage!, question };
}

/** 값은 화면 글자가 아닌 데이터로 저장한다. 점검불가를 켜도 점수는 남겨 둔다. */
export type Rating = { score: number | null; notApplicable: boolean; reason: string };

// 아래 목록은 ARCHITECTURE.md 부록(기존 네이버 폼)에서 옮겼다
const rating = (id: string, label: string): Question => ({ id, type: 'rating', label, required: true });
const note = (id: string, label: string): Question => ({ id, type: 'long', label, required: false });

// 서버를 쓰는 빌드는 시험 문구가 없는 제목을 쓴다. 서버는 같은 id+version의 다른 정의를 받지 않아 version도 다르다.
const sends = typeof __SYNC__ !== 'undefined' && __SYNC__;

export const survey: Survey = {
  id: 'trial', version: sends ? 4 : 3, title: sends ? `${SERVICE_NAME} 평가` : '저장 시험용 평가',
  stages: [
    // 점검일시·점검자·구간·노선·열차는 승차권 값 하나로 답한다(ticket.ts)
    { id: 'ticket', name: '승차권 정보', when: 'always', questions: [
      { id: 'ticket', type: 'ticket', label: '승차권 정보', required: true }
    ] },
    { id: 'before', name: '출발 전', when: 'boardedAtOrigin', questions: [
      rating('before-uniform', '지정 근무복 착용(청결, 단정)'),
      rating('before-ontime', '영접인사 시간 준수'),
      rating('before-greet', '인사(30도) 및 안내(바른자세, 적극성)'),
      rating('before-signal', '수신호 시행'),
      note('before-note', '출발역 기타 의견')
    ] },
    { id: 'during', name: '운행 중', when: 'always', questions: [
      { id: 'crew-name', type: 'short', label: '대상승무원 성명', hint: '모르면 "미상"이라고 적어 주세요.', required: true },
      { id: 'crew-look', type: 'short', label: '대상승무원 인상착의', hint: '알아볼 수 있는 특징을 적어 주세요.', required: true },
      rating('during-inquiry', '고객 문의사항 확인 및 응답'),
      rating('during-speech', '올바른 화법 및 정중한 응대'),
      rating('during-patrol', '객실 순회 적정성 및 목례(15도)'),
      rating('during-clean', '객실(선반 포함) 및 통로 청결'),
      rating('during-special', '특실 직접 서비스(2회: 출발 후, 대전·익산 출발 후)'),
      note('during-note', '운행중 기타 의견')
    ] },
    { id: 'stop', name: '도중 하차역', when: 'intermediate', questions: [
      rating('stop-alight', '우선하차'),
      rating('stop-door', '승강문·발판 지적확인'),
      rating('stop-greet', '인사(15도) 및 안내'),
      rating('stop-signal', '수신호'),
      rating('stop-announce', '안내방송 적의시행(방송품질 포함)'),
      note('stop-note', '도중 하차역 기타 의견')
    ] },
    { id: 'after', name: '도착 후', when: 'alightedAtTerminus', questions: [
      rating('after-alight', '우선하차'),
      rating('after-door', '승강문·발판 지적확인'),
      rating('after-greet', '인사(15도) 및 안내(바른자세, 적극성)'),
      rating('after-patrol', '종착순회(미하차 고객·유실물 확인)'),
      note('after-note', '도착후 기타 의견')
    ] },
    { id: 'end', name: '마무리', when: 'always', questions: [
      { id: 'ticket-photo', type: 'photo', label: '승차권 사진 (최대 5장)', required: true },
      { id: 'opinion', type: 'long', label: '점검자 의견 (없으면 "의견 없음")', required: true }
    ] }
  ]
};
