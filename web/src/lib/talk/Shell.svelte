<script lang="ts">
  // 평가자의 틀. 공지·문의는 주소의 #로 고르고, 그 밖에는 평가 화면이다.
  import type { Snippet } from 'svelte';
  import AccountBar from '../account/AccountBar.svelte';
  import { APP_TITLE, SERVICE_NAME } from '../name';
  import DisplaySettings from '../screen/DisplaySettings.svelte';
  import SaveWarning from '../screen/SaveWarning.svelte';
  import { save } from '../screen/writes';
  import { announcer } from '../staff/ui.svelte';
  import { setOpen } from '../storage/db';
  import { startSync } from '../sync/scheduler';
  import Answer from '../general/Answer.svelte';
  import Surveys from '../general/List.svelte';
  import Inquiries from './Inquiries.svelte';
  import Notices from './Notices.svelte';
  import { follow, go, read, route } from './route.svelte';

  let { children }: { children: Snippet } = $props();
  const titles: Record<string, string> = { notices: '공지사항', inquiries: '문의', surveys: '설문' };
  const parts = $derived(route.hash.split('/'));
  const screen = $derived(parts[0] in titles ? parts[0] : '');

  async function click(event: MouseEvent) {
    const next = follow(event, (name) => name in titles || name === 'home');
    if (next === undefined) return;
    if (next !== 'home') return void go(next);
    // '홈'은 열어 둔 평가도 닫는다
    await save(() => setOpen(null));
    void go('');
  }

  // 푸시 알림을 눌렀다(service-worker.js). 같은 화면이면 그대로 둔다.
  $effect(() => {
    const open = ({ data }: MessageEvent) => {
      if (data?.type === 'open' && typeof data.hash === 'string' && data.hash !== route.hash) void go(data.hash);
    };
    navigator.serviceWorker?.addEventListener('message', open);
    navigator.serviceWorker?.startMessages();
    return () => navigator.serviceWorker?.removeEventListener('message', open);
  });

  // 공지·문의 화면에 있는 동안에도 계속 보낸다. 평가 화면은 스스로 보낸다.
  const away = $derived(!!screen);
  $effect(() => {
    if (away) return startSync();
  });
</script>

<svelte:window onclickcapture={click} onhashchange={read} onpopstate={read} />
<svelte:head>{#if screen}<title>{titles[screen]} | {APP_TITLE}</title>{/if}</svelte:head>

{#if screen}
  <header class="sticky top-0 z-[1] border-b border-[var(--silver)] bg-background pt-[env(safe-area-inset-top)]">
    <div class="mx-auto flex min-h-16 max-w-xl flex-wrap items-center justify-between gap-x-3 px-4 py-1">
      <p class="m-0 font-bold">{SERVICE_NAME}{#if !__SYNC__} <span class="text-sm font-normal text-muted-foreground">시험판</span>{/if}</p>
      <DisplaySettings />
    </div>
  </header>
  <AccountBar />
  <main class="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-4 pb-24">
    <SaveWarning drafts={[]} ondiscard={() => {}} />
    {#if screen === 'notices'}
      <Notices />
    {:else if screen === 'surveys'}
      {#if parts[1]}{#key parts[1]}<Answer id={parts[1]} />{/key}{:else}<Surveys />{/if}
    {:else}
      {#key parts[1]}<Inquiries id={parts[1]} />{/key}
    {/if}
  </main>
{:else}
  {@render children()}
{/if}
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 z-[4] flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if announcer.text}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{announcer.text}</p>{/if}
</div>
