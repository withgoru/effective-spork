import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftCount, draftKey, pruneDrafts } from './drafts';
import { deleteContent, logOut, wipeOrder } from './session';
import { ACCOUNT, dbName } from './store';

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

describe('브라우저가 푸시 구독에 답하지 않아도', () => {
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
  let asked: ReturnType<typeof vi.fn>, restarted: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    asked = vi.fn(() => new Promise(() => {}));
    restarted = vi.fn();
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: asked } }) } });
    vi.stubGlobal('location', { pathname: '/', search: '', replace: restarted });
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    localStorage.setItem(ACCOUNT, JSON.stringify({ userId: 'u' }));
    const db = new Dexie(dbName('u'));
    db.version(1).stores({ t: 'id' });
    await db.table('t').put({ id: 1 });
    db.close();
  });

  for (const [name, run] of [['원격 삭제', () => deleteContent('u')], ['로그아웃', logOut]] as const) {
    it(`${name}: 내용부터 지우고, 잠시 뒤에 끝난다`, async () => {
      let done = false;
      const running = run().then(() => (done = true));
      await vi.waitFor(async () => {
        expect(asked).toHaveBeenCalled();
        expect(await Dexie.exists(dbName('u'))).toBe(false);
      });
      expect(done).toBe(false); // 알림 정리는 아직 기다리는 중이다
      await running;
      expect(restarted).toHaveBeenCalledTimes(name === '로그아웃' ? 1 : 0);
    }, 10_000);
  }
});
