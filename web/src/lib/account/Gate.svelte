<script lang="ts">
  // KTX_SYNC 빌드의 입구. 로그인하지 않았으면 로그인 화면을 먼저 보여준다.
  import { onMount, type Snippet } from 'svelte';
  import Staff from '../staff/Shell.svelte';
  import { db } from '../storage/db';
  import { pruneDrafts } from './drafts';
  import Login from './Login.svelte';
  import Talk from '../talk/Shell.svelte';
  import { finishDeletes, probe, settle } from './session';
  import { session } from './state.svelte';
  import { ACCOUNT, readAccount, wiping } from './store';

  let { children }: { children: Snippet } = $props();
  let ready = $state(false);
  let stuck = $state(false);

  /** 다른 창에서 로그인·로그아웃했으면 이 창의 저장소를 닫고 다시 연다 */
  function follow() {
    if (session.deleting || readAccount()?.userId === session.account?.userId) return;
    db.close({ disableAutoOpen: true });
    location.reload();
  }

  onMount(() => {
    const storage = (e: StorageEvent) => (!e.key || e.key === ACCOUNT) && follow();
    const online = () => void settle();
    addEventListener('storage', storage);
    addEventListener('pageshow', follow);
    addEventListener('online', online);
    (async () => {
      if (wiping.all().length) {
        const timer = setTimeout(() => (stuck = true), 5000);
        await finishDeletes();
        clearTimeout(timer);
      }
      if (!session.account) await probe();
      void settle();
      pruneDrafts(session.account?.userId);
      ready = true;
    })().catch(() => (stuck = true));
    return () => {
      removeEventListener('storage', storage);
      removeEventListener('pageshow', follow);
      removeEventListener('online', online);
    };
  });
</script>

{#if session.deleting || !ready}
  <main class="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-8">
    <p class="m-0" role="status">{session.deleting || stuck ? '휴대폰의 내용을 삭제하는 중…' : '불러오는 중…'}</p>
    {#if stuck}<p class="m-0">오래 걸리면 이 앱이 열린 다른 창을 모두 닫고 다시 열어 주세요.</p>{/if}
  </main>
{:else if !session.account || session.asking}
  <Login />
{:else if session.account.userId && session.account.role !== 'evaluator'}
  <Staff {children} />
{:else if session.account.userId}
  <Talk {children} />
{:else}
  {@render children()}
{/if}
