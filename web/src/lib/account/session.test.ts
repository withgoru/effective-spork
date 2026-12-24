import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftCount, draftKey, pruneDrafts } from './drafts';
import { deleteContent, wipeOrder } from './session';

const detail = { code: 'session_revoked_wipe', userId: 'u', sessionId: 's' };

describe('wipeOrder', () => {
  it('is only a 401 session_revoked_wipe that names the account and session', () => {
    expect(wipeOrder(401, { detail })).toEqual({ userId: 'u', sessionId: 's' });
    for (const [status, data] of [
      [403, { detail }], [200, { detail }], [500, { detail }],
      [401, { detail: { ...detail, code: 'session_expired' } }],
      [401, { detail: { ...detail, code: 'session_invalid' } }],
      [401, { detail: { ...detail, code: 'login_required' } }],
      [401, { detail: { ...detail, code: 'account_inactive' } }],
      [401, { detail: { code: detail.code, sessionId: 's' } }],
      [401, { detail: { code: detail.code, userId: '', sessionId: 's' } }],
      [401, undefined], [401, 'session_revoked_wipe']
    ] as const) expect(wipeOrder(status, data)).toBeUndefined();
  });
});

describe('저장하지 않은 설문 편집본', () => {
  const storage = () => {
    const map = new Map<string, string>();
    return {
      get length() { return map.size; },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k)
    };
  };
  beforeEach(() => {
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    for (const [user, survey] of [['u', '1'], ['u', '2'], ['other', '1']]) sessionStorage.setItem(draftKey(user, survey!), '{}');
    sessionStorage.setItem('effective-spork-notice', 'remote');
  });

  it('원격 로그아웃은 지시받은 계정의 것만 지운다', async () => {
    await deleteContent('u');
    expect([draftCount('u'), draftCount('other')]).toEqual([0, 1]);
    expect(sessionStorage.getItem('effective-spork-notice')).toBe('remote');
  });

  it('계정이 바뀌거나 없어지면 남은 것을 지운다', () => {
    pruneDrafts('u');
    expect([draftCount('u'), draftCount('other')]).toEqual([2, 0]);
    pruneDrafts(undefined);
    expect(draftCount('u')).toBe(0);
  });
});
