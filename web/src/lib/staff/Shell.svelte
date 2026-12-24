<script lang="ts">
  // 관리자·운영자 화면의 틀. 화면은 주소의 #로 고른다. '평가 작성'은 평가자와 같은 화면이다.
  import type { Snippet } from 'svelte';
  import AccountBar from '../account/AccountBar.svelte';
  import { startSync } from '../sync/scheduler';
  import { isOperator } from './api';
  import Accounts from './Accounts.svelte';
  import Cohorts from './Cohorts.svelte';
  import Detail from './Detail.svelte';
  import Export from './Export.svelte';
  import List from './List.svelte';
  import NavBar from './NavBar.svelte';
  import './staff.css';
  import { announcer } from './ui.svelte';

  let { children }: { children: Snippet } = $props();
  const screens = { list: List, export: Export, cohorts: Cohorts, accounts: Accounts };
  const titles = { list: '평가 목록', detail: '평가 검토', export: '내보내기', cohorts: '기수', accounts: '계정', write: '평가 작성' };
  let hash = $state(location.hash.slice(1));
  const parts = $derived(hash.split('/'));
  const screen = $derived((parts[0] in titles && (parts[0] !== 'detail' || parts[1]) ? parts[0] : 'list') as keyof typeof titles);
  const operator = $derived(isOperator());

  function read() {
    const next = location.hash.slice(1);
    if (next === hash || next === 'content') return;
    hash = next;
    window.scrollTo(0, 0);
  }
  // 관리 화면에 있는 동안에도 이 계정의 평가는 계속 보낸다. 평가 작성 화면은 스스로 보낸다.
  const away = $derived(screen !== 'write');
  $effect(() => {
    if (away) return startSync();
  });
</script>

<svelte:window onhashchange={read} onpopstate={read} />
<svelte:head>{#if screen !== 'write'}<title>{titles[screen]} | 열차 모니터링 {operator ? '운영자' : '관리자'}</title>{/if}</svelte:head>

<NavBar {screen} {operator} />
{#if screen === 'write'}
  {@render children()}
{:else}
  <AccountBar width="max-w-6xl" class={operator ? 'op-bar' : ''} />
  <main class="staff mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-4 pb-24">
    {#if screen === 'detail'}
      {#key parts[1]}<Detail id={parts[1]} />{/key}
    {:else}
      {const Screen = $derived(screens[screen as keyof typeof screens])}
      <Screen />
    {/if}
  </main>
{/if}
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 z-[4] flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if announcer.text}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{announcer.text}</p>{/if}
</div>
