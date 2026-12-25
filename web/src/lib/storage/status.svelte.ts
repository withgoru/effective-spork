/**
 * 저장 상태. "저장됨"은 실제 쓰기가 끝났고, 저장 못 한 입력이 하나도 없을 때만 보인다.
 * 실패는 쓰기 대상별로 남고, 같은 대상을 더 나중에 저장하는 데 성공해야 풀린다.
 */
import { clock } from '../dates';
import { writeKeys } from './keys';

export const status = $state({
  pending: 0,
  /** 비어 있지 않을 때만 "저장됨"을 보여준다. */
  savedAt: '',
  /** 비어 있지 않으면 경고를 보여준다. failures 중 하나의 오류 이름. */
  error: '',
  /** 아직 저장하지 못한 대상 → 오류 이름 */
  failures: {} as Record<string, string>
});

let seq = 0;
const failedAt = new Map<string, number>();
const savedSeq = new Map<string, number>();

/**
 * 저장 함수가 돌려준 Promise를 그대로 넘긴다. .then()으로 감싼 Promise는 대상을 알 수 없어
 * key를 직접 주지 않으면 실패가 dismiss() 전까지 남는다.
 */
export async function track(write: Promise<unknown>, key?: string): Promise<boolean> {
  const order = ++seq;
  const target = key ?? writeKeys.get(write) ?? `untracked:${order}`;
  status.pending++;
  try {
    await write;
    savedSeq.set(target, Math.max(order, savedSeq.get(target) ?? 0));
    if ((failedAt.get(target) ?? order) < order) clear(target);
    if (!status.error) status.savedAt = clock(Date.now());
    return true;
  } catch (e) {
    // 더 나중 값이 이미 저장됐다면 잃은 것이 없다
    if ((savedSeq.get(target) ?? 0) < order) {
      failedAt.set(target, Math.max(order, failedAt.get(target) ?? 0));
      status.failures[target] = e instanceof Error ? e.name : String(e);
      status.error = status.failures[target];
      status.savedAt = '';
    }
    return false;
  } finally {
    status.pending--;
  }
}

function clear(target: string) {
  failedAt.delete(target);
  delete status.failures[target];
  status.error = Object.values(status.failures)[0] ?? '';
}

/** 이용자가 경고를 확인하고 그 입력을 포기할 때만 부른다. key가 없으면 전부. */
export function dismiss(key?: string): void {
  for (const target of key === undefined ? [...failedAt.keys()] : [key]) clear(target);
}
