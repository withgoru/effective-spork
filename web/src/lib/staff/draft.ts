/** 설문 편집기의 임시 저장본을 다루는 순수 함수(server/API.md '설문 정의 형식'). */
import type { Entry, Question, QuestionType, Stage } from '../survey/schema';

export type Draft = { title: string; description?: string; stages: Stage[] };
export type PublishError = { code: string; stageId: string | null; questionId: string | null };

export const typeNames: Record<Exclude<QuestionType, 'ticket'>, string> = {
  rating: '평가 (슬라이더 하나)', group: '평가 묶음 (슬라이더 여러 개)', short: '단답형', long: '장문형', single: '객관식 (하나)',
  multi: '체크박스 (여러 개)', dropdown: '드롭다운', scale: '선형 배율', number: '숫자', date: '날짜', time: '시간', photo: '사진', info: '텍스트 블록'
};
export const MAX_QUESTIONS = 200;
export const MAX_ENTRIES = 50;
export const hasOptions = (type: QuestionType) => type === 'single' || type === 'multi' || type === 'dropdown';

export const newId = (prefix: 'q' | 'o' | 'i') => `${prefix}-${crypto.randomUUID()}`;
export const entry = (prefix: 'o' | 'i', label: string): Entry => ({ id: newId(prefix), label: label.slice(0, 500) });

export function newQuestion(type: QuestionType, label = ''): Question {
  const base: Question = { id: newId('q'), type, label: label.slice(0, 500), required: type !== 'info' && type !== 'long' };
  if (type === 'info') base.text = '';
  if (hasOptions(type)) base.options = [entry('o', '옵션 1')];
  if (type === 'group') base.items = [entry('i', '항목 1')];
  if (type === 'scale') (base.min = 1), (base.max = 5);
  return base;
}

/** 승무원 정보(crew-)는 ID가 바뀌어도 내보내기에서 계속 빼야 한다 */
export const isSensitive = (q: Question) => !!q.sensitive || q.id.startsWith('crew-');
const carried = (q: Question): Pick<Question, 'hint' | 'sensitive'> => ({ ...(q.hint && { hint: q.hint }), ...(isSensitive(q) && { sensitive: true }) });

const shape = (type: QuestionType) => (type === 'dropdown' ? 'single' : type);

/**
 * 유형을 바꾸면 답 모양이 달라지므로 새 ID를 준다(객관식↔드롭다운은 같은 모양).
 * origin은 처음 ID를 기억한다: 원래 유형으로 되돌리면 ID도 되돌려 내보내기의 열이 이어진다.
 */
export function changeType(q: Question, type: QuestionType, origin: Map<string, { id: string; type: QuestionType }>): Question {
  if (shape(type) === shape(q.type)) return { ...q, type, ...(type === 'dropdown' ? { other: q.other } : {}) };
  const first = origin.get(q.id) ?? { id: q.id, type: q.type };
  const next = newQuestion(type, q.label);
  if (shape(first.type) === shape(type)) next.id = first.id;
  else origin.set(next.id, first);
  if (type !== 'info') Object.assign(next, carried(q), { required: q.type === 'info' ? next.required : q.required });
  else next.text = q.hint ?? '';
  if (hasOptions(type) && q.options?.length) Object.assign(next, { options: q.options, ...(q.other && { other: true }) });
  return next;
}

/** 복제본은 새 문항이므로 문항·항목·선택지에 새 ID를 준다 */
export function duplicate(q: Question): Question {
  // q는 프록시가 아니어야 한다(부르는 쪽이 $state.snapshot을 넘긴다)
  const copy = structuredClone(q);
  copy.id = newId('q');
  if (isSensitive(q)) copy.sensitive = true;
  copy.options &&= copy.options.map((o) => entry('o', o.label));
  copy.items &&= copy.items.map((i) => entry('i', i.label));
  return copy;
}

/** 붙여 넣은 글을 줄마다 하나로. 시트의 여러 칸은 첫 칸, 앞의 글머리표·번호는 뺀다. */
export const lines = (text: string) =>
  text.split(/\r?\n|[\u2028\u2029]/)
    .map((line) => (line.split('\t').find((cell) => cell.trim()) ?? '').replace(/^\s*(?:[-•*·▪○●]|\d{1,3}[.)])\s+/, '').trim())
    .filter(Boolean);

export const nameOf = (q: Question) => q.label.trim() || (q.type === 'info' ? (q.text ?? '').trim().slice(0, 20) || '텍스트 블록' : '제목 없는 질문');

const errorNames: Record<string, string> = {
  title_required: '설문 제목을 적어 주세요', stage_name_required: '탭 이름을 적어 주세요', label_required: '질문 제목이 비어 있습니다',
  info_empty: '텍스트 블록이 비어 있습니다', options_required: '옵션이 하나 이상 있어야 합니다', items_required: '항목이 하나 이상 있어야 합니다',
  entry_label_required: '비어 있는 옵션이나 항목이 있습니다', duplicate_id: '같은 ID가 두 번 쓰였습니다. 그 문항을 삭제하고 다시 만들어 주세요',
  type_changed: '이전 버전과 답 모양이 다릅니다. 그 문항을 삭제하고 새로 만들어 주세요'
};

/** 배포를 막은 문제를 화면 글자와 고칠 자리로. 평가 묶음의 항목 ID는 그 묶음으로 간다. */
export function describe(draft: Draft, error: PublishError): { text: string; stageId?: string; questionId?: string } {
  const stage = draft.stages.find((s) => s.id === error.stageId);
  const question = stage?.questions.find((q) => q.id === error.questionId) ?? stage?.questions.find((q) => q.items?.some((i) => i.id === error.questionId));
  const where = [stage?.name.trim(), question && nameOf(question)].filter(Boolean).join(' · ');
  return { text: `${where ? `${where}: ` : ''}${errorNames[error.code] ?? error.code}`, stageId: stage?.id, questionId: question?.id };
}

/** 서버는 적힌 것 밖의 값을 받지 않는다. 비어 있는 선택 필드는 보내지 않는다. */
export function clean(draft: Draft): Draft {
  const copy: Draft = JSON.parse(JSON.stringify(draft));
  if (!copy.description) delete copy.description;
  for (const stage of copy.stages) {
    for (const q of stage.questions) {
      for (const key of ['hint', 'minLabel', 'maxLabel', 'sensitive', 'other'] as const) if (!q[key]) delete q[key];
    }
  }
  return copy;
}
