/**
 * 웹 푸시 켜고 끄기(server/API.md의 "푸시 알림"). KTX_SYNC 빌드의 평가자에게만 쓴다.
 * 켠 계정 ID를 localStorage에 두고, 그 계정으로 다시 들어오면 묻지 않고 서버에 다시 등록한다.
 */
import { checkSession, request } from '../account/session';
import { readAccount } from '../account/store';
import { forgetPush, OPTED } from './forget';

export type PushState = 'unavailable' | 'ios-install' | 'unsupported' | 'denied' | 'off' | 'on';
export type Push = { state: PushState; publicKey: string };

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// iPadOS는 Mac이라고 말한다
const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;
const userId = () => readAccount()?.userId ?? '';

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function registration(): Promise<ServiceWorkerRegistration> {
  // 서비스워커가 없으면 ready는 끝나지 않는다
  return Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('service worker')), 10_000))]);
}

/** 구독을 만들고(있으면 그대로) 지금 세션에 등록한다 */
async function register(publicKey: string): Promise<void> {
  const { pushManager } = await registration();
  const key = bytes(publicKey);
  let subscription = await pushManager.getSubscription();
  const old = subscription?.options.applicationServerKey;
  // 서버의 키가 바뀌었으면 옛 구독으로는 받을 수 없다
  if (subscription && old && new Uint8Array(old).join() !== key.join()) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  const reply = await request('PUT', '/push/subscription', { endpoint, keys });
  if (reply?.status !== 204) throw new Error(String(reply?.status ?? 'offline'));
}

/** 지금 상태. 확인할 수 없으면 undefined. 켜 두었던 계정이면 여기서 다시 등록한다. */
export async function pushState(): Promise<Push | undefined> {
  if ((await checkSession()) !== 'ok') return;
  const reply = await request('GET', '/push');
  if (reply?.status !== 200) return;
  const publicKey = (reply.data as { publicKey: string | null }).publicKey ?? '';
  const is = (state: PushState) => ({ state, publicKey });
  if (!publicKey) return is('unavailable');
  if (!supported()) return is(ios() && !installed() ? 'ios-install' : 'unsupported');
  if (Notification.permission === 'denied') return is('denied');
  if (Notification.permission !== 'granted' || localStorage.getItem(OPTED) !== userId()) return is('off');
  return register(publicKey).then(() => is('on'), () => is('off'));
}

/** '알림 받기'를 누른 때에만 부른다. 허용을 묻는 것이 첫 일이어야 한다(iOS는 누른 직후에만 묻는다). */
export async function turnOn(publicKey: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  await register(publicKey);
  localStorage.setItem(OPTED, userId());
  return 'on';
}

export async function turnOff(): Promise<void> {
  await forgetPush();
  await request('DELETE', '/push/subscription');
}
