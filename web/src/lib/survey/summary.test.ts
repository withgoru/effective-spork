import { describe, expect, it } from 'vitest';
import { slot, survey } from './schema';
import { STOPS } from './stages';
import { summarize } from './summary';
import type { Ticket } from './ticket';

const ticket: Ticket = { inspectedAt: '2026-12-23T09:00', inspector: '가', from: '서울', to: '부산', route: '경부선', trainType: 'KTX', trainNumber: '001', boardedAtOrigin: false, alightedAtTerminus: true };
const text = (stages: ReturnType<typeof summarize>, key: string) => stages.flatMap((s) => s.rows).find((r) => r.key === key)?.text;

describe('summarize', () => {
  it('lists visible stages only, even when a hidden one has answers', () => {
    const answers = { [slot('ticket', 'ticket')]: ticket, [slot('before', 'before-note')]: '숨은 답' };
    expect(summarize(survey, answers, []).map((s) => s.id)).toEqual(['ticket', 'during', 'stop-1', 'after', 'end']);
  });

  it('turns values into words', () => {
    const stages = summarize(survey, {
      [slot('ticket', 'ticket')]: ticket,
      [slot('during', 'during-inquiry')]: { score: 4, notApplicable: false, reason: '' },
      [slot('during', 'during-speech')]: { score: 2, notApplicable: true, reason: ' 못 봄 ' },
      [slot('during', 'crew-name')]: '  '
    }, []);
    expect(text(stages, 'ticket:ticket:점검일시')).toBe('2026-12-23 09:00');
    expect(text(stages, 'ticket:ticket:점검 구간')).toBe('서울 → 부산');
    expect(text(stages, 'ticket:ticket:시발역에서 승차')).toBe('아니요');
    expect(text(stages, 'during:during-inquiry')).toBe('우수');
    expect(text(stages, 'during:during-speech')).toBe('점검불가 (이유: 못 봄)');
    expect(text(stages, 'during:crew-name')).toBe('입력 안 함');
    expect(text(stages, 'during:during-patrol')).toBe('입력 안 함');
  });

  it('keeps each stop apart and counts photos', () => {
    const stages = summarize(survey, {
      [slot(STOPS.stageId, STOPS.questionId)]: ['stop-1', 'stop-b'],
      [slot('stop-b', 'stop-name')]: '대전'
    }, [{ stageId: 'end', questionId: 'ticket-photo' }, { questionId: 'ticket-photo' }]);
    expect(text(stages, 'stop-1:stop-name')).toBe('입력 안 함');
    expect(text(stages, 'stop-b:stop-name')).toBe('대전');
    expect(text(stages, 'end:ticket-photo')).toBe('사진 2장');
  });
});
