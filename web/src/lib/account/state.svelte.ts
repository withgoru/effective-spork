import { readAccount, type Account } from './store';

class Session {
  account = $state.raw<Account | undefined>(readAccount());
  /** 서버가 다시 로그인하라고 했다. 작성은 계속한다. */
  needLogin = $state('' as '' | 'expired' | 'inactive');
  /** 로그인 화면을 보여달라고 했다 */
  asking = $state(false);
  /** 휴대폰의 내용을 지우는 중 */
  deleting = $state(false);
}
export const session = new Session();
