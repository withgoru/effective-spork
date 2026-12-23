/**
 * 저장 함수가 돌려준 Promise에 "무엇을 쓰는 중인지"를 붙여 둔다.
 * track()은 이 키로, 실패한 입력이 정말 다시 저장됐는지 판단한다.
 */
export const writeKeys = new WeakMap<Promise<unknown>, string>();

export function keyed<T>(key: string, write: Promise<T>): Promise<T> {
  writeKeys.set(write, key);
  return write;
}
