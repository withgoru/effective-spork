/**
 * 로그인한 계정과, 앱이 꺼져도 마저 해야 하는 일(삭제, 서버에 알림)을 localStorage에 둔다.
 * KTX_SYNC 빌드에서만 쓴다. 평가 내용은 여기에 두지 않는다.
 */
export type Role = 'evaluator' | 'admin' | 'operator';
/** dev는 로그인 없는 개발 서버 */
export type Account = { userId: string; email: string; name: string; role: Role; dev?: undefined } | { dev: true; userId?: undefined };

export const ACCOUNT = 'effective-spork-account';
/** 휴대폰의 내용을 지우기 시작한 계정. 다 지운 뒤에 뺀다. */
const WIPING = 'effective-spork-wiping';
/** 삭제 지시를 따랐고 아직 서버에 알리지 못한 세션 */
const WIPED = 'effective-spork-wiped';
/** 로그아웃했는데 서버에 알리지 못했다 */
const LOGOUT = 'effective-spork-logout';
const DEVICE = 'effective-spork-device';

/** 계정마다 저장소를 따로 둔다. 다른 계정의 내용은 보이지도 보내지지도 않는다. */
export const dbName = (userId?: string) => (userId ? `ktx-monitoring-${userId}` : 'ktx-monitoring');

function read<T>(key: string): T | undefined {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}
/** 저장이 막혀 있으면 던진다. 지우기로 한 것을 적지 못하면 시작하지 않는다. */
function write(key: string, value: unknown): void {
  if (value === undefined || value === false || (Array.isArray(value) && !value.length)) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
}

export const readAccount = () => read<Account>(ACCOUNT);
export const writeAccount = (account: Account | undefined) => write(ACCOUNT, account);

const list = (key: string) => read<string[]>(key) ?? [];
const add = (key: string, id: string) => write(key, [...new Set([...list(key), id])]);
const remove = (key: string, id: string) => write(key, list(key).filter((x) => x !== id));

export const wiping = { all: () => list(WIPING), add: (id: string) => add(WIPING, id), remove: (id: string) => remove(WIPING, id) };
export const wiped = { all: () => list(WIPED), add: (id: string) => add(WIPED, id), remove: (id: string) => remove(WIPED, id) };
export const pendingLogout = { get: () => !!read(LOGOUT), set: (on: boolean) => write(LOGOUT, on) };

/**
 * 로그인에 쓰는 이 휴대폰의 ID. 계정의 내용을 지워도 바꾸지 않는다. 서버가 이 ID로 아직 따르지 않은 삭제 지시를 찾는다.
 * 답을 보낼 때의 ID는 저장소마다 따로다(sync.ts의 deviceId).
 */
export function loginDeviceId(): string {
  let id = read<string>(DEVICE);
  if (!id) write(DEVICE, (id = crypto.randomUUID()));
  return id;
}
