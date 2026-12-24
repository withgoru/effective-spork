import { describe as group, expect, it } from 'vitest';
import { changeType, clean, describe, duplicate, lines, newQuestion } from './draft';

group('설문 임시 저장본', () => {
  it('유형을 바꾸면 새 ID, 되돌리면 처음 ID', () => {
    const origin = new Map();
    const q = { ...newQuestion('rating', '청결'), id: 'before-clean' };
    const short = changeType(q, 'short', origin);
    expect(short.id).not.toBe('before-clean');
    expect(short.label).toBe('청결');
    expect(changeType(changeType(short, 'long', origin), 'rating', origin).id).toBe('before-clean');
  });
  it('객관식과 드롭다운은 ID와 옵션을 그대로 둔다', () => {
    const q = newQuestion('single', 'a');
    const next = changeType(q, 'dropdown', new Map());
    expect([next.id, next.options]).toEqual([q.id, q.options]);
  });
  it('승무원 문항은 새 ID가 되어도 내보내기 제외가 남는다', () => {
    const q = { ...newQuestion('short', '성명'), id: 'crew-name' };
    expect(changeType(q, 'long', new Map()).sensitive).toBe(true);
    expect(duplicate(q).sensitive).toBe(true);
    expect(duplicate(q).id).not.toBe('crew-name');
  });
  it('복제는 항목 ID도 새로 만든다', () => {
    const q = newQuestion('group', 'g');
    expect(duplicate(q).items![0].id).not.toBe(q.items![0].id);
  });
  it('붙여 넣은 줄에서 글머리표를 뺀다', () => {
    expect(lines(' 1. 우선하차\r\n\n- 수신호\t버림\n2) 안내\n3호차 청결')).toEqual(['우선하차', '수신호', '안내', '3호차 청결']);
  });
  it('빈 선택 필드는 보내지 않는다', () => {
    const q = { ...newQuestion('short'), hint: '' };
    const stage = { id: 'end', name: '마무리', questions: [q] };
    expect(clean({ title: 't', description: '', stages: [stage] })).toEqual({ title: 't', stages: [{ ...stage, questions: [{ id: q.id, type: 'short', label: '', required: true }] }] });
  });
  it('항목의 오류는 그 묶음을 가리킨다', () => {
    const q = newQuestion('group', '도착 후');
    const found = describe({ title: 't', stages: [{ id: 'after', name: '도착 후', questions: [q] }] }, { code: 'type_changed', stageId: 'after', questionId: q.items![0].id });
    expect(found.questionId).toBe(q.id);
  });
});
