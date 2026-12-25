/**
 * 로그인, 로그아웃, 원격 삭제(server/API.md의 "로그인과 세션").
 * 휴대폰의 내용을 지우는 때는 둘뿐이다: 본인의 로그아웃, 그리고 401 session_revoked_wipe.
 */
import Dexie from 'dexie';
import { clearDrafts, draftCount } from './drafts';
import { forgetPush } from '../push/forget';
import { db, ownerId } from '../storage/db';
import { status } from '../storage/status.svelte';
import { submitKey, type Submission } from '../sync/submit';
import { unsentTexts } from '../talk/store';
import { unsentSurveys } from '../general/store';
import { session } from './state.svelte';
import { dbName, loginDeviceId, pendingLogout, readAccount, wiped, wiping, writeAccount, type Account, type Role } from './store';

export type Order = { userId: string; sessionId: string };
export type Reply = { status: number; data: unknown; dev: boolean };
export type Notice = 'logout' | 'remote';
const NOTICE = 'effective-spork-notice';

/** 상태와 code가 모두 맞고 누구의 것인지 있을 때만 삭제 지시다 */
export function wipeOrder(status: number, data: unknown): Order | undefined {
  const detail = (data as { detail?: { code?: string } & Partial<Order> } | undefined)?.detail;
  if (status !== 401 || detail?.code !== 'session_revoked_wipe') return;
  const { userId, sessionId } = detail;
  return typeof userId === 'string' && userId && typeof sessionId === 'string' && sessionId ? { userId, sessionId } : undefined;
}

export async function request(method: string, path: string, body?: unknown, timeout = 15_000): Promise<Reply | undefined> {
  const headers: Record<string, string> = method === 'GET' ? {} : { 'x-ktx-request': '1' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  try {
    const response = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(timeout) });
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {}
    return { status: response.status, data, dev: response.headers.get('x-insecure-dev-auth') === '1' };
  } catch {
    return undefined; // 연결하지 못했다
  }
}

/** 화면을 처음부터 다시 연다. 계정이 바뀌면 저장소도 바뀌므로 메모리의 것을 남기지 않는다. */
export function restart(notice?: Notice): void {
  if (notice) sessionStorage.setItem(NOTICE, notice);
  location.replace(location.pathname + location.search);
}
export function takeNotice(): Notice | '' {
  const found = sessionStorage.getItem(NOTICE) as Notice | null;
  sessionStorage.removeItem(NOTICE);
  return found ?? '';
}

/** 지우기로 적은 계정의 저장소를 모두 지운다. 도중에 앱이 꺼졌으면 다음에 열 때 마저 한다. */
export async function finishDeletes(): Promise<void> {
  for (const userId of wiping.all()) {
    // 열려 있으면 닫고, 늦게 끝나는 쓰기가 다시 만들지 않게 한다
    if (userId === ownerId) db.close({ disableAutoOpen: true });
    await Dexie.delete(dbName(userId));
    wiping.remove(userId);
  }
}

/** 이 계정의 휴대폰 내용을 모두 지운다 */
export async function deleteContent(userId: string): Promise<void> {
  wiping.add(userId);
  // 다른 계정이 로그인해 쓰는 중이면 그 계정의 알림은 남긴다
  const current = readAccount()?.userId;
  // 알림 정리는 함께 시작만 한다. 브라우저가 답하지 않아도 지우기는 간다.
  const push = !current || current === userId ? forgetPush() : undefined;
  clearDrafts(userId);
  if (readAccount()?.userId === userId) {
    writeAccount(undefined);
    session.account = undefined; // 입력 화면을 먼저 닫는다
  }
  await finishDeletes();
  await push;
}

/** 지웠다고 알린다. 못 알리면 남겨 두고 다음에, 또는 로그인할 때 알린다. */
export async function report(): Promise<void> {
  for (const sessionId of wiped.all()) {
    const reply = await request('POST', '/session/wiped', { sessionId });
    if (reply?.status === 204 || reply?.status === 409) wiped.remove(sessionId);
  }
}

let obeying: Promise<void> | undefined;
/** 원격 로그아웃. 지운 뒤에 알린다. 여러 요청이 같은 지시를 받아도 한 번만 한다. */
export function obey(order: Order): Promise<void> {
  return (obeying ??= (async () => {
    const mine = readAccount()?.userId === order.userId;
    if (mine) session.deleting = true;
    await deleteContent(order.userId);
    wiped.add(order.sessionId);
    await report();
    if (mine) restart('remote');
  })().finally(() => (obeying = undefined)));
}

/**
 * 삭제 지시면 따르고 true. 그 밖의 401은 다시 로그인하라고 알릴 뿐 아무것도 지우지 않는다.
 */
export async function unauthorized(status: number, data: unknown): Promise<boolean> {
  if (status !== 401) return false;
  const order = wipeOrder(status, data);
  if (order) {
    await obey(order);
    return true;
  }
  const code = (data as { detail?: { code?: string } } | undefined)?.detail?.code;
  const account = readAccount();
  if (account?.userId) session.needLogin = code === 'account_inactive' ? 'inactive' : 'expired';
  else if (account?.dev) {
    // 로그인 없이 쓰던 서버가 로그인을 쓰기 시작했다. 로그인 화면으로 간다. 내용은 남는다.
    writeAccount(undefined);
    session.account = undefined;
  }
  return false;
}

type Me = { userId: string; email: string; name: string; role: Role };
const accountOf = ({ userId, email, name, role }: Me): Account => ({ userId, email, name, role });

/**
 * 보내기 전에 쿠키의 주인이 이 저장소의 주인인지 확인한다. 아니면 아무것도 보내지 않는다.
 * 'login'은 다시 로그인해야 한다는 뜻, 'server'는 지금 확인할 수 없다는 뜻.
 */
export async function checkSession(): Promise<'ok' | 'login' | 'server' | 'denied'> {
  const account = readAccount();
  // 다른 창에서 계정이 바뀌었다. 이 창의 저장소는 보내지 않는다.
  if (account?.userId !== ownerId) return 'server';
  if (!ownerId) return 'ok'; // 로그인 없는 개발 서버
  const reply = await request('GET', '/session');
  if (!reply) return 'server';
  if (await unauthorized(reply.status, reply.data)) return 'server';
  if (reply.status === 401) return 'login';
  if (reply.status === 403) return 'denied';
  const me = reply.data as Me | undefined;
  if (reply.status !== 200 || !me?.userId) return 'server';
  if (me.userId !== ownerId) {
    session.needLogin = 'expired';
    return 'login';
  }
  session.needLogin = '';
  const next = accountOf(me);
  if (JSON.stringify(next) !== JSON.stringify(account)) {
    writeAccount(next);
    session.account = next;
  }
  return 'ok';
}

/** 계정이 없을 때: 로그인 없는 개발 서버면 그대로 쓰고, 아니면 로그인 화면 */
export async function probe(): Promise<void> {
  const reply = await request('GET', '/session', undefined, 5000);
  if (!reply) return;
  if (await unauthorized(reply.status, reply.data)) return;
  if (reply.status === 404 && reply.dev && !readAccount()) {
    writeAccount({ dev: true });
    session.account = { dev: true };
  }
}

/** 로그아웃이나 삭제를 서버에 알리지 못했으면 다시 알린다 */
export async function settle(): Promise<void> {
  // 새 로그인과 겹치면 방금 만든 세션을 끝낼 수 있어 같은 잠금 안에서 한다
  await alone(tellLogout);
  await report();
}

async function tellLogout(): Promise<void> {
  if (!pendingLogout.get() || readAccount()) return;
  const reply = await request('POST', '/session/logout');
  const order = reply && wipeOrder(reply.status, reply.data);
  if (order) await obey(order);
  if (reply?.status === 204 || order) pendingLogout.set(false);
}

/** 로그인과 전송이 겹치면 한 계정의 내용이 다른 계정의 쿠키로 갈 수 있다. 같은 잠금을 쓴다. */
const alone = <T>(task: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('ktx-sync', task) as Promise<T>) : task());

export type LoginResult = { ok: true; wiped: boolean } | { ok: false; status: number; code: string };

export function logIn(email: string, code: string, totp: string): Promise<LoginResult> {
  return alone(async () => {
    const followed: string[] = [];
    for (let attempt = 0; attempt < 50; attempt++) {
      const wipedSessionIds = [...new Set([...wiped.all(), ...followed])].slice(-50);
      const reply = await request('POST', '/login', { email, code, deviceId: loginDeviceId(), ...(totp && { totp }), ...(wipedSessionIds.length && { wipedSessionIds }) });
      if (!reply) return { ok: false, status: 0, code: 'offline' };
      const order = wipeOrder(reply.status, reply.data);
      if (order) {
        // 이 휴대폰에 아직 따르지 않은 삭제 지시. 지운 뒤 같은 코드로 다시 보낸다.
        await deleteContent(order.userId);
        wiped.add(order.sessionId);
        followed.push(order.sessionId);
        continue;
      }
      const me = reply.data as (Me & { detail?: { code?: string } }) | undefined;
      if (reply.status !== 200 || !me?.userId) return { ok: false, status: reply.status, code: me?.detail?.code ?? String(reply.status) };
      writeAccount(accountOf(me));
      pendingLogout.set(false);
      for (const id of wipedSessionIds) wiped.remove(id);
      return { ok: true, wiped: followed.length > 0 };
    }
    return { ok: false, status: 0, code: 'server' };
  });
}

export async function logOut(): Promise<void> {
  const userId = readAccount()?.userId;
  if (!userId) return;
  // 먼저 적어 둔다. 여기서 앱이 꺼져도 다음에 열 때 지운다.
  wiping.add(userId);
  pendingLogout.set(true);
  writeAccount(undefined);
  session.deleting = true;
  session.account = undefined;
  clearDrafts(userId);
  const push = forgetPush();
  await finishDeletes();
  await push; // 화면을 다시 열기 전에. 오래 걸리면 그만 기다린다.
  // 여기서는 잠금을 기다리지 않는다. 이 창의 전송이 긴 사진을 보내는 중일 수 있고, 로그인 화면은 아직 없다.
  await tellLogout();
  await report();
  restart('logout');
}

/**
 * 지우면 되돌릴 수 없는 것: 서버에 없는 내용. queued는 '제출 대기', other는 그 밖에 보내지 않은 것이 있는 평가 수.
 * texts는 보내지 않은 공지·문의·답장 글의 수. surveys는 서버에 없는 답이 있는 일반 설문 수. drafts는 이 탭에서 저장하지 않은 설문 수. unsaved는 휴대폰에도 저장하지 못한 입력.
 */
export async function unsent(): Promise<{ queued: number; other: number; texts: number; surveys: number; drafts: number; unsaved: boolean }> {
  const unsaved = status.pending > 0 || !!status.error;
  return db.transaction('r', [db.evaluations, db.answers, db.photos, db.meta, db.outbox], async () => {
    const [evaluations, answers, photos, entries] = await Promise.all([db.evaluations.toArray(), db.answers.toArray(), db.photos.toArray(), db.meta.where('key').startsWith('sync:').toArray()]);
    const meta = new Map(entries.map((e) => [e.key, e.value]));
    let queued = 0, other = 0;
    for (const { id, updatedAt, deleted } of evaluations) {
      if (deleted) continue;
      if ((meta.get(submitKey(id)) as Submission | undefined)?.queued) queued++;
      else if (
        (meta.get(`sync:eval:${id}`) as { updatedAt?: number } | undefined)?.updatedAt !== updatedAt ||
        meta.has(`sync:gone:${id}`) || meta.has(`sync:block:eval:${id}`) ||
        answers.some((a) => a.evaluationId === id && a.localRev > a.ackedRev) ||
        photos.some((p) => p.evaluationId === id && meta.get(`sync:photo:${p.id}`) !== (p.deleted ? 'deleted' : 'sent'))
      ) other++;
    }
    return { queued, other, texts: await unsentTexts(), surveys: await unsentSurveys(), drafts: draftCount(ownerId), unsaved };
  });
}
