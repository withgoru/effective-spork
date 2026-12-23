/** 언제 보낼지: 열 때, 다시 돌아올 때, 연결될 때, 입력한 뒤 잠시 뒤, "지금 보내기". */
import { liveQuery } from 'dexie';
import { link, sync } from './state.svelte';
import { inspect, syncOnce, Transient, unblock } from './sync';

export const DEBOUNCE = 2000;
export const backoff = (failures: number) => Math.min(120_000, 5000 * 2 ** (failures - 1));

let failures = 0;
let running: Promise<void> | undefined;
let again = false;
let retry: ReturnType<typeof setTimeout> | undefined;

/** 여러 창이 같은 것을 동시에 보내지 않게 한다. */
const alone = (task: () => Promise<void>): Promise<void> => (navigator.locks ? navigator.locks.request('ktx-sync', task) : task());

export function run(manual = false): Promise<void> {
  clearTimeout(retry);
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
    if (manual) await unblock();
    await syncOnce();
  })
    .then(
      () => {
        failures = 0;
        link.error = '';
      },
      (e) => {
        failures++;
        link.error = navigator.onLine === false ? 'offline' : e instanceof Transient ? 'server' : 'local';
        retry = setTimeout(run, backoff(failures));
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
  const resume = () => document.visibilityState === 'visible' && void run();
  const online = () => ((failures = 0), void run());
  const offline = () => (link.error = 'offline');
  document.addEventListener('visibilitychange', resume);
  addEventListener('pageshow', resume);
  addEventListener('online', online);
  addEventListener('offline', offline);
  void run();
  return () => {
    subscription.unsubscribe();
    clearTimeout(debounce);
    clearTimeout(retry);
    failures = 0;
    document.removeEventListener('visibilitychange', resume);
    removeEventListener('pageshow', resume);
    removeEventListener('online', online);
    removeEventListener('offline', offline);
  };
}
