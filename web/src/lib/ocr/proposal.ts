/** 읽은 값을 승차권에 넣는 규칙. 적어 둔 값은 바꾸겠다고 고른 것만 바꾼다. */
import type { Ticket } from '../survey/ticket';
import type { Receipt } from './parse';

export type Field = 'inspectedAt' | 'from' | 'to' | 'trainType' | 'trainNumber';
export type Proposed = { key: Field; label: string; value: string };

const labels: [Field, string][] = [['inspectedAt', '점검일시'], ['from', '출발역'], ['to', '도착역'], ['trainType', '열차 종류'], ['trainNumber', '열차번호']];

export function propose(r: Receipt): Proposed[] {
  // 점검일시는 날짜와 출발 시각이 모두 있어야 채울 수 있다
  const values: Partial<Record<Field, string>> = { ...r, inspectedAt: r.date && r.departTime ? `${r.date}T${r.departTime}` : undefined };
  return labels.flatMap(([key, label]) => (values[key] ? [{ key, label, value: values[key] }] : []));
}

/** 화면에 보이는 글. 점검일시의 'T'만 빈칸으로 바꾼다('KTX'의 T는 그대로). */
export const shown = (key: Field, value: string) => (key === 'inspectedAt' ? value.replace('T', ' ') : value);

/** current는 누르는 순간의 값이다. 빈칸과 replace에 든 항목만 채운다. */
export function accept(current: Ticket, proposed: Proposed[], replace: ReadonlySet<Field>): { next: Ticket; changed: Field[] } {
  const next = { ...current };
  const changed: Field[] = [];
  for (const { key, value } of proposed) {
    if (current[key] === value || (current[key].trim() && !replace.has(key))) continue;
    next[key] = value;
    changed.push(key);
  }
  return { next, changed };
}
