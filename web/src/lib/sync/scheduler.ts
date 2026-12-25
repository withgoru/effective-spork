/**
 * 언제 보낼지: 열 때, 다시 돌아올 때, 연결될 때, 입력한 뒤 잠시 뒤, "지금 보내기".
 * 입력한 뒤를 빼고는 보내기 전에 서버와 비교한다(pull.ts).
 */
import { liveQuery } from 'dexie';
import { db, ownerId } from '../storage/db';
import { readAccount } from '../account/store';
import { fetchSurveys, flushSurveys } from '../general/store';
import { checkSession } from '../account/session';
import { fetchInquiries, fetchNotices, flush } from '../talk/store';
import { pullOnce } from './pull';
import { link, sync } from './state.svelte';
import { Forbidden, inspect, syncOnce, takeDoubt, Transient, unblock, Unauthenticated } from './sync';

export const DEBOUNCE = 2000;
export const backoff = (failures: number) => Math.min(120_000, 5000 * 2 ** (failures - 1));

let failures = 0;
let running: Promise<void> | undefined;
let again = false;
/** 보내기 전에 서버와 비교해야 한다 */
let stale = true;
let pullFailures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

/** 여러 창이 같은 것을 동시에 보내지 않게 한다. */
const alone = (task: () => Promise<void>): Promise<void> => (navigator.locks ? navigator.locks.request('ktx-sync', task) : task());

export function run(manual = false): Promise<void> {
  clearTimeout(retry);
  if (manual) stale = true;
  if (running) {
    if (manual) return running.then(() => run(true));
    again = true;
    return running;
  }
  if (!manual && navigator.onLine === false) {
    link.error = 'offline';
    return Promise.resolve();
  }
  link.sending = true;
  running = alone(async () => {
    // 쿠키의 주인이 이 저장소의 주인일 때만 보낸다. 원격 로그아웃도 여기서 알게 된다.
    const who = await checkSession();
    if (who === 'login') throw new Unauthenticated('login');
    if (who === 'denied') throw new Forbidden('session');
    if (who === 'server') throw new Transient('session');
    if (manual) await unblock();
    let failed: unknown;
    // 공지·문의의 글은 작아서 먼저 보낸다. 실패해도 평가는 보낸다.
    const talk = () => flush(manual).catch((e) => void (failed ??= e));
    // 열 때·돌아올 때·연결될 때는 새 공지와 답변도 받는다. 못 받아도 화면에서 다시 받는다.
    const fresh = stale;
    if (await db.outbox.count()) await talk();
    // 일반 설문의 답. 로그인 없는 개발 서버에는 없다
    if (ownerId) await flushSurveys(manual).catch((e) => void (failed ??= e));
    const push = (submit: boolean) => syncOnce({ submit }).catch((e) => void (failed ??= e));
    if (stale) {
      stale = false;
      // 답과 사진은 비교를 기다리지 않고 먼저 보낸다. 제출은 그 평가를 비교한 뒤에 보낸다.
      await push(false);
      // 비교(받기)에 실패해도 보내기는 막지 않고 늦추지도 않는다. 받지 못하는 사진 하나가 있을 수 있다.
      await pullOnce(push).then(
        () => (pullFailures = 0),
        () => ((stale = true), pullFailures++)
      );
    }
    await push(true);
    // 로그인 없는 개발 서버에는 공지·문의가 없다
    const me = readAccount();
    if (fresh && ownerId) await Promise.all([fetchNotices(), fetchInquiries(), me?.userId && me.role === 'evaluator' ? fetchSurveys() : undefined]).catch(() => {});
    if (takeDoubt()) stale = again = true;
    if (failed) throw failed;
  })
    .then(
      () => {
        failures = 0;
        link.error = '';
        if (pullFailures) retry = setTimeout(run, backoff(pullFailures));
      },
      (e) => {
        failures++;
        link.error = navigator.onLine === false ? 'offline' : e instanceof Unauthenticated ? 'login' : e instanceof Forbidden ? 'denied' : e instanceof Transient ? 'server' : 'local';
        // 로그인이 필요하면 두드리지 않는다. 로그인하면 화면과 함께 다시 시작한다.
        if (link.error !== 'login') retry = setTimeout(run, backoff(failures));
      }
    )
    .finally(() => {
      running = undefined;
      link.sending = false;
      if (again && !failures) void run();
      again = false;
    });
  return running;
}

export function startSync(): () => void {
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let last = '';
  const subscription = liveQuery(inspect).subscribe({
    next: (snapshot) => {
      sync.value = snapshot;
      if (snapshot.signature === last) return;
      last = snapshot.signature;
      clearTimeout(debounce);
      // 실패한 뒤에는 정해 둔 다시 보내기를 기다린다. 입력할 때마다 두드리지 않는다.
      if (snapshot.pending) debounce = setTimeout(() => failures || run(), DEBOUNCE);
    },
    error: () => (link.error = 'local')
  });
  const resume = () => document.visibilityState === 'visible' && ((stale = true), void run());
  const online = () => ((failures = 0), (stale = true), void run());
  const offline = () => (link.error = 'offline');
  document.addEventListener('visibilitychange', resume);
  addEventListener('pageshow', resume);
  addEventListener('online', online);
  addEventListener('offline', offline);
  stale = true;
  void run();
  return () => {
    subscription.unsubscribe();
    clearTimeout(debounce);
    clearTimeout(retry);
    failures = 0;
    pullFailures = 0;
    document.removeEventListener('visibilitychange', resume);
    removeEventListener('pageshow', resume);
    removeEventListener('online', online);
    removeEventListener('offline', offline);
  };
}
