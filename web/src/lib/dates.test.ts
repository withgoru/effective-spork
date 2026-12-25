import { expect, test, vi } from 'vitest';

// 한국 밖의 휴대폰. 모듈의 formatter가 만들어지기 전에 바꾼다
vi.hoisted(() => vi.stubEnv('TZ', 'America/Los_Angeles'));

import { clock, monthDay, unreadable, when } from './dates';
import { evaluationName } from './screen/time';
import { badTime, fromKorea, toKorea } from './talk/store';

test('시간대가 달라도 한국 시간으로 적는다', () => {
  // 한국 2027-01-01 00:30:09, LA는 아직 12월 31일 아침
  const t = Date.UTC(2026, 11, 31, 15, 30, 9);
  expect(new Date(t).getDate()).toBe(31);
  expect(when(t)).toBe('1월 1일 오전 12:30');
  expect(monthDay(t)).toBe('1월 1일');
  expect(clock(t)).toBe('오전 12:30:09');
  expect(evaluationName(undefined, t)).toBe('1월 1일 오전 12:30에 시작');
  expect(evaluationName({ trainNumber: '101' }, t)).toBe('1월 1일 · 열차 101');
  expect(toKorea(t)).toBe('2027-01-01T00:30');
  expect(fromKorea(toKorea(t))).toBe(t - 9000);
  vi.unstubAllEnvs();
});

test('읽을 수 없는 시각은 던지지 않고 알리며, 보내기 전에 걸러진다', () => {
  for (const format of [when, monthDay, clock]) expect(format(NaN)).toBe(unreadable);
  expect(when(fromKorea('20261-12-25T10:30'))).toBe(unreadable);
  expect(badTime('20261-12-25T10:30')).toBe(true);
  expect(badTime('2026-12-25T10:30')).toBe(false);
  expect(badTime('')).toBe(false);
});
