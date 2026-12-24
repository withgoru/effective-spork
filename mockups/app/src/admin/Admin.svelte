<script>
  import ThemeSwitch from '$lib/components/app/ThemeSwitch.svelte';
  import NavBar from './NavBar.svelte';
  import Login from './Login.svelte';
  import { Button } from '$lib/components/ui/button';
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
  let logoutDialog;
  // 로그아웃하면 이 계정이 보내지 않은 글을 지운다. 화면 안의 입력칸은 화면과 함께 사라진다.
  function logout() {
    for (const key of Object.keys(drafts.replies)) if (key.startsWith(`${ui.role}:`)) delete drafts.replies[key];
    enter('');
  }
  // 이 계정이 쓰다 만 답장·보충 정보·문의·공지
  const unsent = () => Object.entries(drafts.replies).some(([key, text]) => key.startsWith(`${ui.role}:`) && text?.trim())
    || [...document.querySelectorAll('main [data-draft]')].some((field) => field.value.trim());
  let losing = $state(false);
  async function askLogout() {
    losing = unsent();
    await tick();
    logoutDialog.showModal();
  }
  $effect(() => { document.title = `${ui.role ? titles[ui.screen] : '로그인'} | 열차 모니터링 관리자 시안`; });
</script>

<svelte:window onhashchange={() => { history.replaceState({ moved: true }, ''); read(); }} />
<a class="skip-link visually-hidden" href="#content" onclick={(e) => { e.preventDefault(); document.getElementById('content').focus(); }}>본문으로 건너뛰기</a>
<NavBar />
{#if ui.role}<AccountBar width="max-w-6xl" class={{ 'op-bar': ui.role === '운영자' }} name={roles[ui.role]} role="{ui.role} 계정" onlogout={askLogout} />{/if}
<main id="content" tabindex="-1" class={['mx-auto flex flex-col gap-4 px-4 pt-4 pb-24', ui.role ? 'max-w-6xl' : 'max-w-xl']}>
  {#if ui.role}<Screen />{:else}<Login onlogin={enter} />{/if}
  <div class="rule mt-8"><ThemeSwitch /></div>
</main>
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if ui.status}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{ui.status}</p>{/if}
</div>

<dialog bind:this={logoutDialog} aria-labelledby="logout-title" class="sheet">
  <h1 id="logout-title">로그아웃할까요?</h1>
  {#if losing}
    <p>보내지 않은 내용이 있습니다. 로그아웃하면 <strong>이 기기에서 삭제되며 되돌릴 수 없습니다.</strong></p>
  {:else}
    <p>로그아웃하면 이 기기의 내용은 지워집니다. 서버에 있는 것은 다음에 로그인하면 다시 보입니다.</p>
    <p>다시 로그인하려면 새 접속 코드가 필요합니다.</p>
  {/if}
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => { if (e.submitter?.value === 'ok') logout(); }}>
    <Button type="submit" value="cancel" size="lg" autofocus>취소</Button>
    <Button type="submit" value="ok" size="lg" variant={losing ? 'destructive' : 'outline'}>{losing ? '삭제하고 로그아웃' : '로그아웃'}</Button>
  </form>
</dialog>
