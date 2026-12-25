<script lang="ts">
  // 관리자·운영자 화면의 틀. 화면은 주소의 #로 고른다. '평가 작성'은 평가자와 같은 화면이다.
  import type { Snippet } from 'svelte';
  import AccountBar from '../account/AccountBar.svelte';
  import SaveWarning from '../screen/SaveWarning.svelte';
  import { startSync } from '../sync/scheduler';
  import { follow, go, read, route } from '../talk/route.svelte';
  import { isOperator } from './api';
  import Accounts from './Accounts.svelte';
  import Cohorts from './Cohorts.svelte';
  import Dashboard from './Dashboard.svelte';
  import Detail from './Detail.svelte';
  import Editor from './Editor.svelte';
  import Export from './Export.svelte';
  import General from './General.svelte';
  import GeneralSurvey from './GeneralSurvey.svelte';
  import List from './List.svelte';
  import NavBar from './NavBar.svelte';
  import Surveys from './Surveys.svelte';
  import './staff.css';
  import Inquiries from './Inquiries.svelte';
  import Notices from './Notices.svelte';
  import { announcer } from './ui.svelte';

  let { children }: { children: Snippet } = $props();
  const screens = { dashboard: Dashboard, list: List, surveys: Surveys, general: General, export: Export, inquiries: Inquiries, notices: Notices, cohorts: Cohorts, accounts: Accounts };
  const titles = { dashboard: '대시보드', list: '평가 목록', detail: '평가 검토', surveys: '설문', survey: '설문 편집', general: '일반 설문', export: '내보내기', inquiries: '문의', notices: '공지', cohorts: '기수', accounts: '계정', write: '평가 작성' };
  const parts = $derived(route.hash.split('/'));
  const screen = $derived((parts[0] in titles && (!['detail', 'survey'].includes(parts[0]) || parts[1]) ? parts[0] : 'list') as keyof typeof titles);
  const operator = $derived(isOperator());

  function click(event: MouseEvent) {
    const next = follow(event, (screen) => screen in titles);
    if (next !== undefined) void go(next);
  }

  // 관리 화면에 있는 동안에도 이 계정의 평가는 계속 보낸다. 평가 작성 화면은 스스로 보낸다.
  const away = $derived(screen !== 'write');
  $effect(() => {
    if (away) return startSync();
  });
</script>

<svelte:window onclickcapture={click} onhashchange={read} onpopstate={read} />
<svelte:head>{#if screen !== 'write'}<title>{titles[screen]} | 열차 모니터링 {operator ? '운영자' : '관리자'}</title>{/if}</svelte:head>

<NavBar {screen} {operator} />
{#if screen === 'write'}
  {@render children()}
{:else}
  <AccountBar width="max-w-6xl" class={operator ? 'op-bar' : ''} />
  <main class="staff mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-4 pb-24">
    <!-- 공지·문의의 글을 저장하지 못하면 여기에서 다시 저장한다 -->
    <SaveWarning drafts={[]} ondiscard={() => {}} />
    {#if screen === 'detail'}
      {#key parts[1]}<Detail id={parts[1]} />{/key}
    {:else if screen === 'inquiries'}
      {#key parts[1]}<Inquiries id={parts[1]} />{/key}
    {:else if screen === 'survey'}
      {#key parts[1]}<Editor id={parts[1]} />{/key}
    {:else if screen === 'general' && parts[1]}
      {#key parts[1]}<GeneralSurvey id={parts[1]} />{/key}
    {:else}
      {const Screen = $derived(screens[screen as keyof typeof screens])}
      <Screen />
    {/if}
  </main>
{/if}
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 z-[4] flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if announcer.text}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{announcer.text}</p>{/if}
</div>
