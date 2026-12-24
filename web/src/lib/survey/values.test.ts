import { describe, expect, it } from 'vitest';
import type { Question, Survey } from './schema';
import { missingItems } from './stages';
import { parseNumber } from './values';

// server/API.md '제출 때의 답 검사'와 같아야 한다
const q = (type: Question['type'], required: boolean, more: Partial<Question> = {}): Question => ({ id: 'a', type, label: 'a', required, ...more });
const problem = (question: Question, value: unknown) => {
  const survey: Survey = { id: 's', version: 1, title: 't', stages: [{ id: 'end', name: 'e', questions: [question] }] };
  return missingItems(survey, { 'end:a': value }, [])[0]?.problem;
};
const options = { options: [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }] };

describe('parseNumber', () => {
  it('수로 읽을 수 없는 글자는 버리지 않고 알려 준다', () => {
    expect(['12', ' -1.5 ', '12.', '.5'].map(parseNumber)).toEqual([12, -1.5, 12, 0.5]);
    for (const text of ['12-', '-', '1,000', '1e3', '0x10', '9'.repeat(400)]) expect(parseNumber(text)).toBeUndefined();
  });
});

describe('제출 때의 답 검사', () => {
  it('빈 답은 필수일 때만 빠진 것', () => {
    for (const [type, value] of [['short', '  '], ['number', null], ['single', { selected: [], other: null }], ['rating', { score: null, notApplicable: false, reason: '' }]] as const) {
      expect(problem(q(type, true, options), value)).toBe('empty');
      expect(problem(q(type, false, options), value)).toBeUndefined();
    }
  });
  it.each([
    [q('date', false), '2026-02-30'],
    [q('time', false), '25:00'],
    [q('number', false), '3'],
    [q('scale', false, { min: 1, max: 5 }), 6],
    [q('scale', false, { min: 1, max: 5 }), 2.5],
    [q('single', false, { ...options, other: true }), { selected: [], other: '' }],
    [q('multi', false, { ...options, other: true }), { selected: ['x'], other: ' ' }],
    [q('multi', false, options), { selected: [], other: '글' }],
    [q('multi', false, options), { selected: ['z'], other: null }],
    [q('multi', false, options), { selected: ['x', 'x'], other: null }],
    [q('single', false, options), { selected: ['x', 'y'], other: null }]
  ])('비어 있지 않은데 모양이 틀리면 필수가 아니어도 invalid: %o %o', (question, value) => {
    expect(problem(question, value)).toBe('invalid');
  });
  it('맞는 값은 통과한다', () => {
    expect(problem(q('date', true), '2024-02-29')).toBeUndefined();
    expect(problem(q('number', true), 0)).toBeUndefined();
    expect(problem(q('multi', true, { ...options, other: true }), { selected: ['x'], other: '글' })).toBeUndefined();
  });
});
