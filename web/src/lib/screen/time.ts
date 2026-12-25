import type { Ticket } from '../survey/ticket';

export const when = (t: number) => new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 목록에서 평가를 부르는 이름. 승차권을 적기 전에만 시작 시각을 쓴다. */
export function evaluationName(ticket: Partial<Ticket> | undefined, createdAt: number): string {
  const { inspectedAt = '', trainType = '', trainNumber = '', from = '', to = '' } = ticket ?? {};
  const train = trainNumber ? `${trainType || '열차'} ${trainNumber}` : trainType;
  const section = from || to ? `${from || '?'} → ${to || '?'}` : '';
  if (!train && !section) return `${when(createdAt)}에 시작`;
  const [, month, day] = /^\d+-(\d+)-(\d+)/.exec(inspectedAt) ?? [];
  const date = month ? `${+month}월 ${+day}일` : new Date(createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
  return [date, train, section].filter(Boolean).join(' · ');
}
