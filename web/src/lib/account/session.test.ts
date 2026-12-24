import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { wipeOrder } from './session';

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
