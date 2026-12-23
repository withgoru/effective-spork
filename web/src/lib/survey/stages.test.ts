import { describe, expect, it } from 'vitest';
import { slot, stageFor, survey, type Survey } from './schema';
import { missingItems, visibleStages } from './stages';
import { emptyTicket, ticketComplete, type Ticket } from './ticket';

/** version 1 초안과 함께 저장돼 있는 정의(발췌). when, repeatable이 없다. */
const v1: Survey = { id: 'trial', version: 1, title: 't', stages: [
  { id: 'before', name: '출발 전', questions: [{ id: 'before-uniform', type: 'rating', label: 'u', required: true }] },
  { id: 'end', name: '마무리', questions: [{ id: 'opinion', type: 'long', label: 'o', required: true }] }
] };

const ticket: Ticket = { inspectedAt: '2026-12-23T09:00', inspector: '가', from: '서울', to: '부산', route: '경부선', trainType: 'KTX', trainNumber: '001', boardedAtOrigin: true, alightedAtTerminus: true };
/** version 2의 도중 정차역 정의(발췌) */
const v2: Survey = { id: 'trial', version: 2, title: 't', stages: [
  { id: 'stop', name: '도중 정차역', when: 'intermediate', repeatable: true, questions: [
    { id: 'stop-name', type: 'short', label: 'n', required: false }, { id: 'stop-alight', type: 'rating', label: 'r', required: true }
  ] }
] };
const ids = (t: Partial<Ticket> | undefined) => visibleStages(survey, t && { ...emptyTicket, ...t }).map((s) => s.id);

it('keeps question and stage ids unique, and the ids of version 1', () => {
  const questions = survey.stages.flatMap((s) => s.questions.map((q) => q.id));
  expect(new Set(questions).size).toBe(questions.length);
  expect(questions).toEqual(expect.arrayContaining(['before-uniform', 'before-ontime', 'before-greet', 'before-note', 'ticket-photo', 'opinion']));
  expect(survey.version).toBe(3);
});

describe('visibleStages', () => {
  it.each([
    [true, true, ['ticket', 'before', 'during', 'after', 'end']],
    [true, false, ['ticket', 'before', 'during', 'stop', 'end']],
    [false, true, ['ticket', 'during', 'after', 'end']],
    [false, false, ['ticket', 'during', 'stop', 'end']]
  ])('boarded at origin %s, alighted at terminus %s', (boardedAtOrigin, alightedAtTerminus, expected) => {
    expect(ids({ boardedAtOrigin, alightedAtTerminus })).toEqual(expected);
  });

  it('hides conditional stages until the ticket says', () => {
    expect(ids(undefined)).toEqual(['ticket', 'during', 'end']);
    expect(ids({})).toEqual(['ticket', 'during', 'end']);
  });

  it('has one stop stage without a station name, which the ticket already has', () => {
    const stop = survey.stages.filter((s) => s.when === 'intermediate');
    expect(stop.map((s) => [s.name, s.repeatable])).toEqual([['도중 하차역', undefined]]);
    expect(stop[0].questions.map((q) => q.id)).not.toContain('stop-name');
  });

  it('shows every stage of a version 1 definition', () => {
    expect(visibleStages(v1, undefined).map((s) => s.id)).toEqual(['before', 'end']);
    expect(visibleStages(v1, undefined)).toEqual(v1.stages);
  });
});

describe('version 2 stop answers', () => {
  const via = { ...ticket, alightedAtTerminus: false };
  const saved = { 'stop-1:stop-name': '대전' };

  it('are asked for under stop-1 after getting off before the terminus', () => {
    expect(missingItems(v2, { 'ticket:ticket': via }, []).map((m) => `${m.stageId}:${m.questionId}`)).toEqual(['stop-1:stop-alight']);
  });

  it('stay visible but not required otherwise, and only if there are any', () => {
    expect(visibleStages(v2, ticket)).toEqual([]);
    expect(visibleStages(v2, ticket, saved).map((s) => [s.id, s.questions.some((q) => q.required)])).toEqual([['stop-1', false]]);
    expect(missingItems(v2, { 'ticket:ticket': ticket, ...saved }, [])).toEqual([]);
  });

  it('keeps records in their instance', () => {
    expect(stageFor(v2, 'stop-alight')).toBe('stop-1');
    expect(stageFor(survey, 'stop-alight')).toBe('stop');
  });
});

describe('missingItems', () => {
  const full = (t: Ticket) => {
    const answers: Record<string, unknown> = { 'ticket:ticket': t };
    for (const stage of visibleStages(survey, t))
      for (const q of stage.questions)
        if (q.required && q.type !== 'ticket' && q.type !== 'photo') answers[slot(stage.id, q.id)] = q.type === 'rating' ? { score: 3, notApplicable: false, reason: '' } : '미상';
    return answers;
  };
  const photos = [{ stageId: 'end', questionId: 'ticket-photo' }];
  const found = (answers: Record<string, unknown>, shots = photos) => missingItems(survey, answers, shots).map((m) => `${m.stageId}:${m.questionId}:${m.problem}`);

  it('is empty when everything required is answered', () => {
    expect(found(full(ticket))).toEqual([]);
  });

  it('asks for the ticket, crew fields, photo and opinion', () => {
    expect(found({}, [])).toEqual(expect.arrayContaining(['ticket:ticket:empty', 'during:crew-name:empty', 'during:crew-look:empty', 'end:ticket-photo:empty', 'end:opinion:empty']));
    expect(found({}, []).some((m) => m.startsWith('before:'))).toBe(false);
  });

  it('needs a score, or not-applicable with a reason', () => {
    const answers = full(ticket);
    answers['before:before-uniform'] = { score: null, notApplicable: false, reason: '' };
    answers['before:before-ontime'] = { score: 4, notApplicable: true, reason: ' ' };
    answers['before:before-greet'] = { score: null, notApplicable: true, reason: '못 봄' };
    answers['during:crew-name'] = '  ';
    expect(found(answers)).toEqual(['before:before-uniform:empty', 'before:before-ontime:reason', 'during:crew-name:empty']);
  });

  it('checks the stop stage and ignores hidden stages', () => {
    const t = { ...ticket, alightedAtTerminus: false };
    const answers = full(t);
    delete answers['stop:stop-door'];
    answers['after:after-door'] = { score: null, notApplicable: true, reason: '' };
    expect(found(answers)).toEqual(['stop:stop-door:empty']);
  });

  it('works on a version 1 draft', () => {
    expect(missingItems(v1, {}, []).map((m) => m.questionId)).toEqual(['before-uniform', 'opinion']);
  });
});

it('calls a ticket complete only with every field', () => {
  expect(ticketComplete(ticket)).toBe(true);
  expect(ticketComplete(undefined)).toBe(false);
  expect(ticketComplete({ ...ticket, inspector: ' ' })).toBe(false);
  expect(ticketComplete({ ...ticket, alightedAtTerminus: null })).toBe(false);
});
