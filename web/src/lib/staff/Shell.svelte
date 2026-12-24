<script lang="ts">
  // 관리자·운영자 화면의 틀. 화면은 주소의 #로 고른다. '평가 작성'은 평가자와 같은 화면이다.
  import { tick, type Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import AccountBar from '../account/AccountBar.svelte';
  import { startSync } from '../sync/scheduler';
  import { isOperator } from './api';
  import Accounts from './Accounts.svelte';
  import Cohorts from './Cohorts.svelte';
  import Detail from './Detail.svelte';
  import Editor from './Editor.svelte';
  import Export from './Export.svelte';
  import List from './List.svelte';
  import NavBar from './NavBar.svelte';
  import Surveys from './Surveys.svelte';
  import './staff.css';
  import { announcer } from './ui.svelte';

  let { children }: { children: Snippet } = $props();
  const screens = { list: List, surveys: Surveys, export: Export, cohorts: Cohorts, accounts: Accounts };
  const titles = { list: '평가 목록', detail: '평가 검토', surveys: '설문', survey: '설문 편집', export: '내보내기', cohorts: '기수', accounts: '계정', write: '평가 작성' };
  let hash = $state(location.hash.slice(1));
  const parts = $derived(hash.split('/'));
  const screen = $derived((parts[0] in titles && (!['detail', 'survey'].includes(parts[0]) || parts[1]) ? parts[0] : 'list') as keyof typeof titles);
  const operator = $derived(isOperator());

  function read() {
    const next = location.hash.slice(1);
    if (next === hash || next === 'content') return;
    hash = next;
    window.scrollTo(0, 0);
  }
  /**
   * 화면 링크는 상태가 빈 새 history 항목으로 옮긴다. 브라우저의 # 이동에 맡기면 SvelteKit이 앞 항목의 상태
   * (열어 둔 평가)를 새 항목에 복사해, 평가 작성의 '처음으로'가 관리 화면으로 나가고 메뉴가 듣지 않는다.
   */
  async function follow(event: MouseEvent) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = (event.target as Element).closest('a')?.getAttribute('href');
    if (!href?.startsWith('#') || !(href.slice(1).split('/')[0] in titles)) return;
    event.preventDefault();
    if (href === location.hash) return window.scrollTo(0, 0);
    // 화면을 먼저 바꾼다. 평가 작성 화면이 남은 채 상태가 비면 열어 둔 평가를 닫은 것으로 적는다.
    hash = href.slice(1);
    window.scrollTo(0, 0);
    await tick();
    await goto(href, { shallow: true, state: {}, persistState: true });
  }

  // 관리 화면에 있는 동안에도 이 계정의 평가는 계속 보낸다. 평가 작성 화면은 스스로 보낸다.
  const away = $derived(screen !== 'write');
  $effect(() => {
    if (away) return startSync();
  });
</script>

<svelte:window onclickcapture={follow} onhashchange={read} onpopstate={read} />
<svelte:head>{#if screen !== 'write'}<title>{titles[screen]} | 열차 모니터링 {operator ? '운영자' : '관리자'}</title>{/if}</svelte:head>

<NavBar {screen} {operator} />
{#if screen === 'write'}
  {@render children()}
{:else}
  <AccountBar width="max-w-6xl" class={operator ? 'op-bar' : ''} />
  <main class="staff mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-4 pb-24">
    {#if screen === 'detail'}
      {#key parts[1]}<Detail id={parts[1]} />{/key}
    {:else if screen === 'survey'}
      {#key parts[1]}<Editor id={parts[1]} />{/key}
    {:else}
      {const Screen = $derived(screens[screen as keyof typeof screens])}
      <Screen />
    {/if}
  </main>
{/if}
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 z-[4] flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if announcer.text}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{announcer.text}</p>{/if}
</div>
