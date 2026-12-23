/** 전송 상태. 화면은 이것만 읽는다. */
import type { Snapshot } from './sync';

// 통째로 바꿔 넣으므로 raw. 객체의 속성에 $state.raw를 두려면 class여야 한다.
class Latest {
  value = $state.raw<Snapshot | undefined>(undefined);
}
export const sync = new Latest();
export const link = $state({ sending: false, error: '' as '' | 'offline' | 'server' | 'local' });
