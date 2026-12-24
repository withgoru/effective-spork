/** 답의 모양. 채워졌는지의 판정은 서버(server/app/validation.py)와 같아야 한다. */
import type { Question, QuestionType } from './schema';

/** single·multi·dropdown의 답. other는 "기타"의 직접 입력, 고르지 않았으면 null */
export type Choice = { selected: string[]; other: string | null };
export const isChoice = (type: QuestionType) => type === 'single' || type === 'multi' || type === 'dropdown';

export function choiceOf(value: unknown): Choice {
  const v = value as Partial<Choice> | null | undefined;
  return { selected: Array.isArray(v?.selected) ? v.selected : [], other: typeof v?.other === 'string' ? v.other : null };
}

/** 고른 것의 화면 글자. 저장된 것은 모자라도 그대로 보여 준다. */
export function choiceText(q: Question, value: unknown): string {
  const { selected, other } = choiceOf(value);
  const chosen = selected.map((id) => q.options?.find((o) => o.id === id)?.label ?? id);
  if (other !== null) chosen.push(`기타: ${other.trim() || '(내용 없음)'}`);
  return chosen.join(', ');
}

export function isDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** 적은 글자를 수로. 수가 아니면 undefined */
export function parseNumber(text: string): number | undefined {
  const n = /^\s*-?(\d+(\.\d*)?|\.\d+)\s*$/.test(text) ? Number(text) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** 답하지 않은 것. 비어 있지 않은 값은 필수가 아니어도 모양이 맞아야 한다. */
export function isEmpty(type: QuestionType, value: unknown): boolean {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
  if (type === 'rating' && v) return v.score == null && (v.notApplicable == null || v.notApplicable === false);
  if (isChoice(type) && v) return (v.selected == null || (Array.isArray(v.selected) && !v.selected.length)) && v.other == null;
  return value == null || (typeof value === 'string' && !value.trim());
}

/** 비어 있지 않은 답의 모양. 사진과 승차권은 여기서 보지 않는다. */
export function wellFormed(q: Question, value: unknown): boolean {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
  switch (q.type) {
    case 'rating': return !!v && (v.notApplicable == null || v.notApplicable === false) && [1, 2, 3, 4, 5].includes(v.score as number);
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'date': return isDate(value);
    case 'time': return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    case 'scale': return typeof value === 'number' && Number.isInteger(value) && value >= q.min! && value <= q.max!;
    case 'single':
    case 'multi':
    case 'dropdown': {
      if (!v || !Array.isArray(v.selected)) return false;
      const { selected } = v;
      const other = v.other ?? null;
      const ids = new Set<unknown>(q.options?.map((o) => o.id));
      if (!selected.every((id) => ids.has(id)) || new Set(selected).size !== selected.length) return false;
      if (other !== null && (!q.other || typeof other !== 'string' || !other.trim())) return false;
      return q.type === 'multi' || selected.length + (other === null ? 0 : 1) === 1;
    }
    default: return typeof value === 'string';
  }
}

/** 잘못 적은 값을 어떻게 고치는지 */
export function invalidNote(q: Question, value: unknown): string {
  if (isChoice(q.type)) {
    const { other } = choiceOf(value);
    if (other !== null && !other.trim()) return "'기타'를 골랐으면 내용을 적어 주세요";
  }
  if (q.type === 'number') return '숫자만 적어 주세요';
  return '적은 값이 맞지 않습니다. 다시 골라 주세요';
}
