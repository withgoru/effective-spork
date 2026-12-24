/** 로그아웃·원격 삭제: 이 브라우저의 푸시 구독을 끊는다. 연결이 없어도 되고, 서버에 남은 주소는 410으로 지워진다. */
export const OPTED = 'effective-spork-push';

export async function forgetPush(): Promise<void> {
  try {
    localStorage.removeItem(OPTED);
    const registration = await navigator.serviceWorker?.getRegistration();
    for (const shown of (await registration?.getNotifications?.()) ?? []) shown.close();
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // 지우기를 막지 않는다
  }
}
