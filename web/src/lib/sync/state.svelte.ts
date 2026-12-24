/** 전송 상태. 화면은 이것만 읽는다. */
import { parseKey } from '../screen/writes';
import { status } from '../storage/status.svelte';
import type { SubmitStatus } from './submit';
import type { Snapshot } from './sync';

// 통째로 바꿔 넣으므로 raw. 객체의 속성에 $state.raw를 두려면 class여야 한다.
class Latest {
  value = $state.raw<Snapshot | undefined>(undefined);
}
export const sync = new Latest();

/** 서버에서 받아 바뀐 답. 열려 있는 입력 화면이 따라 바뀐다. */
export type Arrived = { evaluationId: string; changes: { slot: string; before: unknown; after: unknown }[] };
class Incoming {
  value = $state.raw<Arrived | undefined>(undefined);
}
export const arrived = new Incoming();
export const link = $state({ sending: false, error: '' as '' | 'offline' | 'server' | 'local' | 'login' | 'denied' });

/**
 * 화면에 보여줄 제출 상태. 제출한 뒤에 고친 것이 저장에 실패하면, 저장소의 내용은 제출한 것과 같아도
 * 화면의 내용은 다르므로 '제출 완료'라고 하지 않는다.
 */
export function submissionOf(evaluationId: string): SubmitStatus & { unsaved?: boolean } {
  const current: SubmitStatus = sync.value?.submissions.get(evaluationId) ?? { state: 'none' };
  if (current.state !== 'done') return current;
  const lost = Object.keys(status.failures).some((key) => {
    // 사진 삭제 실패는 어느 평가인지 알 수 없어, 모두 '고친 것이 있다'로 본다
    if (key.startsWith('remove-photo:')) return true;
    const target = parseKey(key);
    return target.kind !== 'other' && target.evaluationId === evaluationId;
  });
  return lost ? { ...current, state: 'changed', unsaved: true } : current;
}
