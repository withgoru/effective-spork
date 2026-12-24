/** 로그아웃·원격 삭제: 이 브라우저의 푸시 구독을 끊는다. 연결이 없어도 되고, 서버에 남은 주소는 410으로 지워진다. */
export const OPTED = 'effective-spork-push';

/** 브라우저가 답하지 않을 수 있다. 이만큼만 기다린다 */
export const GIVE_UP = 2500;

/** 내용 삭제는 이것에 기대지 않는다. 먼저 지우고 기다리거나, 기다리지 않고 함께 시작한다. */
export function forgetPush(): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([unsubscribe(), new Promise<void>((done) => (timer = setTimeout(done, GIVE_UP)))]).finally(() => clearTimeout(timer));
}

async function unsubscribe(): Promise<void> {
  try {
    localStorage.removeItem(OPTED);
    const registration = await navigator.serviceWorker?.getRegistration();
    for (const shown of (await registration?.getNotifications?.()) ?? []) shown.close();
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // 지우기를 막지 않는다
  }
}
