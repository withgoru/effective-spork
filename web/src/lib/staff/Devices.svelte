<script lang="ts">
  // 운영자: 한 계정의 기기 세션과 원격 로그아웃. 확인창은 휴대폰 내용 삭제를 알린다.
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import { when } from '../screen/time';
  import { call, explain, type Session, type User } from './api';
  import Dialog from './Dialog.svelte';
  import Problem from './Problem.svelte';
  import { announcer } from './ui.svelte';

  let user = $state.raw<User>();
  let sessions = $state.raw<Session[]>();
  /** 지금 이 화면을 쓰는 세션 */
  let mine = $state('');
  let target = $state.raw<Session>();
  let error = $state('');
  let list = $state<Dialog>(), confirm = $state<Dialog>();

  const states = { active: '로그인 중', expired: '만료됨', wipe_pending: '로그아웃 요청함 · 연결되면 지움', wiped: '로그아웃하고 지움' };
  /** userAgent를 알아볼 만큼만 */
  function device(ua: string | null): string {
    const os = ua?.match(/iPhone|iPad|Android|Windows|Macintosh|Linux/)?.[0];
    const browser = ua?.match(/SamsungBrowser|Edg|Firefox|CriOS|Chrome|Safari/)?.[0];
    const names: Record<string, string> = { Macintosh: 'Mac', SamsungBrowser: '삼성 인터넷', Edg: 'Edge', CriOS: 'Chrome' };
    return [os, browser].map((v) => v && (names[v] ?? v)).filter(Boolean).join(' · ') || '알 수 없는 기기';
  }

  const load = async () => (sessions = (await call<{ sessions: Session[] }>('GET', `/users/${user!.id}/sessions`)).sessions);

  export async function show(next: User) {
    user = next;
    sessions = undefined;
    error = '';
    await tick();
    list?.show();
    try {
      mine = (await call<{ sessionId: string }>('GET', '/session')).sessionId;
      await load();
    } catch (e) {
      error = explain(e);
    }
  }
  async function ask(session: Session) {
    target = session;
    await tick();
    confirm?.show();
  }
  async function revoke() {
    error = '';
    try {
      await call('POST', `/users/${user!.id}/sessions/${target!.id}/revoke`);
      announcer.say(`${user!.name}의 기기 로그아웃을 요청했습니다. 휴대폰이 연결되면 내용을 지웁니다.`);
      await load();
    } catch (e) {
      error = explain(e);
    }
  }
</script>

<Dialog bind:this={list} title="{user?.name ?? ''}의 기기">
  <p><span class="op-tag">운영자 전용</span></p>
  <Problem text={error} />
  {#if sessions}
    <ul class="m-0 list-none p-0" role="list">
      {#each sessions as s (s.id)}
        <li class="flex flex-col gap-1 border-b border-[var(--silver)] py-3">
          <strong>{device(s.userAgent)}{s.id === mine ? ' (지금 이 기기)' : ''}</strong>
          <span>{states[s.state]}</span>
          <span class="text-sm text-muted-foreground">마지막 사용 {when(s.lastUsedAt)} · 로그인 {when(s.createdAt)}</span>
          {#if s.state === 'active' || s.state === 'expired'}
            <Button variant="destructive" class="self-start" onclick={() => ask(s)}>원격 로그아웃<span class="visually-hidden">: {device(s.userAgent)}, 마지막 사용 {when(s.lastUsedAt)}</span></Button>
          {/if}
        </li>
      {:else}
        <li class="py-3">로그인한 기기가 없습니다.</li>
      {/each}
    </ul>
  {:else if !error}
    <p role="status">불러오는 중…</p>
  {/if}
  <form method="dialog" class="actions"><Button type="submit" variant="outline">닫기</Button></form>
</Dialog>

<Dialog bind:this={confirm} title="{user?.name ?? ''}의 {device(target?.userAgent ?? null)}에서 로그아웃할까요?">
  {#if target?.id === mine}<p class="rule-danger font-bold">지금 쓰고 있는 이 기기입니다. 이 화면도 로그아웃되고 내용이 지워집니다.</p>{/if}
  <p>휴대폰을 잃어버렸을 때 씁니다. 다시 쓰려면 새로 로그인해야 합니다.</p>
  <p>휴대폰에 저장된 내용은 <strong>보내지 않은 것까지 모두 삭제되며 되돌릴 수 없습니다.</strong></p>
  <p>휴대폰이 서버에 연결될 때 적용됩니다. 오프라인이면 그때까지 내용이 남아 있습니다. 아직 쓰지 않은 접속 코드도 무효가 됩니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && revoke()}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">삭제하고 로그아웃</Button>
  </form>
</Dialog>
