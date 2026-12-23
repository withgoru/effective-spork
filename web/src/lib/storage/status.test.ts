import { beforeEach, describe, expect, it } from 'vitest';
import { keyed } from './keys';
import { dismiss, status, track } from './status.svelte';

const fail = () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
const ok = () => Promise.resolve();
function deferred() {
  let resolve!: () => void, reject!: (e: Error) => void;
  const promise = new Promise<void>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
// 키는 테스트마다 다르게 쓴다
let n = 0, a = '', b = '';
beforeEach(() => { dismiss(); status.savedAt = ''; n++; a = `a${n}`; b = `b${n}`; });

describe('track', () => {
  it('shows saved only after the write finishes', async () => {
    const write = deferred();
    const done = track(write.promise);
    expect([status.pending, status.savedAt]).toEqual([1, '']);
    write.resolve();
    expect(await done).toBe(true);
    expect(status.pending).toBe(0);
    expect(status.savedAt).not.toBe('');
  });

  it('keeps the warning and hides saved when an unrelated write succeeds', async () => {
    await track(ok());
    expect(await track(keyed(a, fail()))).toBe(false);
    await track(keyed(b, ok()));
    await track(ok());
    expect([status.error, status.savedAt]).toEqual(['QuotaExceededError', '']);
  });

  it('clears the warning when the same target is saved later', async () => {
    await track(keyed(a, fail()));
    await track(keyed(a, ok()));
    expect(status.error).toBe('');
    expect(status.savedAt).not.toBe('');
  });

  it('keeps the warning until every failed target is saved', async () => {
    await track(keyed(a, fail()));
    await track(keyed(b, fail()));
    await track(keyed(a, ok()));
    expect(Object.keys(status.failures)).toEqual([b]);
    expect(status.savedAt).toBe('');
  });

  it('does not let an older success clear a newer failure', async () => {
    const older = deferred(), newer = deferred();
    const first = track(older.promise, a), second = track(newer.promise, a);
    newer.reject(new Error('x'));
    await second;
    older.resolve();
    await first;
    expect([status.error, status.savedAt]).toEqual(['Error', '']);
  });

  it('ignores an older failure once a newer write of the target succeeded', async () => {
    const older = deferred(), newer = deferred();
    const first = track(older.promise, a), second = track(newer.promise, a);
    newer.resolve();
    await second;
    older.reject(new Error('x'));
    await first;
    expect(status.error).toBe('');
  });

  it('keeps a failure with no known target until dismissed', async () => {
    await track(fail());
    await track(ok());
    expect(status.error).toBe('QuotaExceededError');
    dismiss();
    expect(status.error).toBe('');
  });
});
