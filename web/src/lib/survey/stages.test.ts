import { describe, expect, it } from 'vitest';
import { slot, stageFor, survey, type Survey } from './schema';
import { addStop, expandStages, missingItems, newStopId, removeStop, stageLabel, stopList, visibleStages } from './stages';
import { emptyTicket, ticketComplete, type Ticket } from './ticket';

/** version 1 초안과 함께 저장돼 있는 정의(발췌). when, repeatable이 없다. */
const v1: Survey = { id: 'trial', version: 1, title: 't', stages: [
  { id: 'before', name: '출발 전', questions: [{ id: 'before-uniform', type: 'rating', label: 'u', required: true }] },
  { id: 'end', name: '마무리', questions: [{ id: 'opinion', type: 'long', label: 'o', required: true }] }
] };

const ticket: Ticket = { inspectedAt: '2026-12-23T09:00', inspector: '가', from: '서울', to: '부산', route: '경부선', trainType: 'KTX', trainNumber: '001', boardedAtOrigin: true, alightedAtTerminus: true };
const ids = (t: Partial<Ticket> | undefined, stops?: string[]) => visibleStages(survey, t && { ...emptyTicket, ...t }, stops).map((s) => s.id);

it('keeps question and stage ids unique, and the ids of version 1', () => {
  const questions = survey.stages.flatMap((s) => s.questions.map((q) => q.id));
  expect(new Set(questions).size).toBe(questions.length);
  expect(questions).toEqual(expect.arrayContaining(['before-uniform', 'before-ontime', 'before-greet', 'before-note', 'ticket-photo', 'opinion']));
  expect(survey.version).toBe(2);
});

describe('visibleStages', () => {
  it.each([
    [true, true, ['ticket', 'before', 'during', 'after', 'end']],
    [true, false, ['ticket', 'before', 'during', 'stop-1', 'end']],
    [false, true, ['ticket', 'during', 'stop-1', 'after', 'end']],
    [false, false, ['ticket', 'during', 'stop-1', 'end']]
  ])('boarded at origin %s, alighted at terminus %s', (boardedAtOrigin, alightedAtTerminus, expected) => {
    expect(ids({ boardedAtOrigin, alightedAtTerminus })).toEqual(expected);
  });

  it('hides conditional stages until the ticket says', () => {
    expect(ids(undefined)).toEqual(['ticket', 'during', 'end']);
    expect(ids({})).toEqual(['ticket', 'during', 'end']);
  });

  it('shows added stops, numbered, on any journey', () => {
    const stops = visibleStages(survey, ticket, ['stop-1', 'stop-x']).filter((s) => s.baseId === 'stop');
    expect(stops.map((s) => [s.id, s.name])).toEqual([['stop-1', '도중 정차역 1'], ['stop-x', '도중 정차역 2']]);
  });

  it('shows every stage of a version 1 definition', () => {
    expect(visibleStages(v1, undefined).map((s) => s.id)).toEqual(['before', 'end']);
    expect(expandStages(v1)).toMatchObject(v1.stages);
  });
});

describe('stop instances', () => {
  it('makes new ids and reads the stored list', () => {
    expect(newStopId()).toMatch(/^stop-.{36}$/);
    expect(newStopId()).not.toBe(newStopId());
    expect(stopList({})).toEqual([]);
    expect(stopList({ 'stops:list': ['stop-1', 'stop-x'] })).toEqual(['stop-1', 'stop-x']);
  });

  it('keeps records in their instance', () => {
    expect(stageFor(survey, 'stop-alight', 'stop-x')).toBe('stop-x');
    expect(stageFor(survey, 'stop-alight')).toBe('stop-1');
    expect(stageFor(survey, 'opinion', 'stop-x')).toBe('end');
  });
});

describe('missingItems', () => {
  const full = (t: Ticket, stops: string[] = []) => {
    const answers: Record<string, unknown> = { 'ticket:ticket': t };
    if (stops.length) answers['stops:list'] = stops;
    for (const stage of visibleStages(survey, t, stops))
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

  it('checks each stop on its own and ignores hidden stages', () => {
    const t = { ...ticket, alightedAtTerminus: false };
    const answers = full(t, ['stop-1', 'stop-x']);
    delete answers['stop-x:stop-door'];
    answers['after:after-door'] = { score: null, notApplicable: true, reason: '' };
    expect(found(answers)).toEqual(['stop-x:stop-door:empty']);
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

describe('addStop, removeStop', () => {
  const through = { ...ticket };
  const via = { ...ticket, alightedAtTerminus: false };
  const shown = (t: Ticket, stops: string[]) => visibleStages(survey, t, stops).filter((s) => s.repeatable).map((s) => s.id);

  it('adds only one id while the stop stage is hidden', () => {
    const { stops, id } = addStop(survey, through, []);
    expect(stops).toEqual([id]);
    expect(id).not.toBe('stop-1');
  });

  it('keeps the shown default stop when adding', () => {
    const { stops, id } = addStop(survey, via, []);
    expect(stops).toEqual(['stop-1', id]);
  });

  it('leaves one new blank stop after removing the last one, so removed answers stay away', () => {
    const stops = removeStop(survey, via, [], 'stop-1');
    expect(stops).toHaveLength(1);
    expect(stops[0]).not.toBe('stop-1');
    expect(shown(via, stops)).toEqual(stops);
    // 승차권 답이 바뀌면 숨고, 되돌리면 다시 보인다
    expect(shown(through, stops)).toEqual([]);
    expect(addStop(survey, through, stops).stops).toHaveLength(1);
  });

  it('hides the stage after removing a manually added stop, without reviving stop-1 later', () => {
    const { stops, id } = addStop(survey, through, []);
    const left = removeStop(survey, through, stops, id);
    expect(shown(through, left)).toEqual([]);
    expect(shown(via, left)).toEqual(left);
    expect(left).not.toContain('stop-1');
    expect(left).not.toContain(id);
  });

  it('removes only the chosen stop', () => {
    expect(removeStop(survey, via, ['stop-1', 'stop-a', 'stop-b'], 'stop-a')).toEqual(['stop-1', 'stop-b']);
  });
});

it('tells stops apart by number and station name', () => {
  const answers = { [slot('stops', 'list')]: ['stop-1', 'stop-a'], [slot('stop-a', 'stop-name')]: ' 대전 ' };
  expect(stageLabel(survey, answers, 'stop-1')).toBe('도중 정차역 1');
  expect(stageLabel(survey, answers, 'stop-a')).toBe('도중 정차역 2(대전)');
  expect(stageLabel(survey, answers, 'stop-gone')).toBe('삭제한 도중 정차역');
  expect(stageLabel(survey, answers, 'end')).toBe('마무리');
});
