<script>
  import ThemeSwitch from '$lib/components/app/ThemeSwitch.svelte';
  import NavBar from './NavBar.svelte';
  import Login from './Login.svelte';
  import AccountBar from '$lib/components/app/AccountBar.svelte';
  import { drafts } from '$lib/inquiries.svelte.js';
  import { tick } from 'svelte';
  import Dashboard from './Dashboard.svelte';
  import List from './List.svelte';
  import Detail from './Detail.svelte';
  import Export from './Export.svelte';
  import Notices from './Notices.svelte';
  import Surveys from './Surveys.svelte';
  import Editor from './Editor.svelte';
  import Accounts from './Accounts.svelte';
  import Cohorts from './Cohorts.svelte';
  import Inquiries from './Inquiries.svelte';
  import Results from './Results.svelte';
  import { ui, titles, roles, setRole } from './data.svelte.js';
  const screens = { dashboard: Dashboard, list: List, detail: Detail, export: Export, notices: Notices, surveys: Surveys, editor: Editor, accounts: Accounts, cohorts: Cohorts, inquiries: Inquiries, results: Results };
  function read() {
    const h = location.hash.slice(1);
    if (h && !(h in screens)) return;
    ui.screen = h || 'dashboard';
    ui.status = '';
    window.scrollTo(0, 0);
  }
  read();
  const Screen = $derived(screens[ui.screen]);
  async function enter(role) {
    setRole(role);
    ui.status = '';
    location.hash = 'dashboard';
    await tick();
    document.getElementById('content').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function logout() { drafts.replies = {}; enter(''); }
  $effect(() => { document.title = `${ui.role ? titles[ui.screen] : '로그인'} | 열차 모니터링 관리자 시안`; });
</script>

<svelte:window onhashchange={() => { history.replaceState({ moved: true }, ''); read(); }} />
<a class="skip-link visually-hidden" href="#content" onclick={(e) => { e.preventDefault(); document.getElementById('content').focus(); }}>본문으로 건너뛰기</a>
<NavBar />
{#if ui.role}<AccountBar width="max-w-6xl" class={{ 'op-bar': ui.role === '운영자' }} name={roles[ui.role]} role="{ui.role} 계정" onlogout={logout} />{/if}
<main id="content" tabindex="-1" class={['mx-auto flex flex-col gap-4 px-4 pt-4 pb-24', ui.role ? 'max-w-6xl' : 'max-w-xl']}>
  {#if ui.role}<Screen />{:else}<Login onlogin={enter} />{/if}
  <div class="rule mt-8"><ThemeSwitch /></div>
</main>
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if ui.status}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{ui.status}</p>{/if}
</div>
