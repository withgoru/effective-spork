<script>
  import { app, titles } from '$lib/store.svelte.js';
  import ThemeSwitch from '$lib/components/app/ThemeSwitch.svelte';
  import Drawer from '$lib/components/app/Drawer.svelte';
  import ThemeToggle from '$lib/components/app/ThemeToggle.svelte';
  import AccountBar from '$lib/components/app/AccountBar.svelte';
  import { Button } from '$lib/components/ui/button';
  import { tick } from 'svelte';
  import { go } from '$lib/store.svelte.js';
  import { save } from '$lib/auth.js';
  import { drafts } from '$lib/inquiries.svelte.js';
  import Login from './screens/Login.svelte';
  import Home from './screens/Home.svelte';
  import Upload from './screens/Upload.svelte';
  import Ticket from './screens/Ticket.svelte';
  import Check from './screens/Check.svelte';
  import Review from './screens/Review.svelte';
  import Notices from './screens/Notices.svelte';
  import Surveys from './screens/Surveys.svelte';
  import Inquiries from './screens/Inquiries.svelte';
  const screens = { home: Home, upload: Upload, ticket: Ticket, check: Check, review: Review, notices: Notices, surveys: Surveys, inquiries: Inquiries };
  function read() {
    const h = location.hash.slice(1);
    if (h && !(h in screens)) return; // 건너뛰기 링크 등
    app.screen = h || 'home';
    app.status = '';
    window.scrollTo(0, 0);
  }
  read();
  let logoutDialog;
  const filled = (values) => values.some((v) => v?.trim());
  // 아직 서버에 없는 것. '제출 대기'는 건수를 따로 알린다.
  let warn = $state({ pending: 0, other: false });
  function unsent() {
    let survey;
    try { survey = JSON.parse(localStorage.getItem('ktx-mockup-survey')); } catch { /* 저장이 막힌 환경 */ }
    const draft = !app.submitted && !app.pending && (Object.values(app.answers).some(Boolean) || filled([...Object.values(app.fields), ...Object.values(app.reasons), app.opinion]));
    const other = draft
      || (survey && !survey.done && (survey.happy || survey.good.length || survey.say.trim()))
      || filled([drafts.title, drafts.body, ...Object.values(drafts.replies)]);
    return { pending: app.pending ? 1 : 0, other: Boolean(other) };
  }
  // 로그아웃하면 이 휴대폰의 내용을 모두 지운다. 서버에 있는 것(제출한 평가, 보낸 글)은 남는다.
  function discard() {
    // app.server는 서버 사본을 흉내 낸 것. 다시 로그인하면 여기에서 받아 온다.
    app.server = app.submitted ? JSON.parse(JSON.stringify({ answers: app.answers, fields: app.fields, reasons: app.reasons, opinion: app.opinion })) : null;
    Object.assign(app, { stage: 'before', answers: {}, fields: {}, reasons: {}, opinion: '', pending: false, tried: false });
    drafts.title = drafts.body = '';
    drafts.replies = {};
    try {
      const survey = JSON.parse(localStorage.getItem('ktx-mockup-survey'));
      if (survey) localStorage.setItem('ktx-mockup-survey', JSON.stringify({ happy: '', good: [], say: '', done: survey.done }));
    } catch { /* 저장이 막힌 환경 */ }
  }
  async function logout() {
    discard();
    save({});
    app.loggedIn = false;
    app.status = '';
    go('home');
    await tick();
    document.getElementById('content').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  async function askLogout() {
    warn = unsent();
    await tick();
    logoutDialog.showModal();
  }
  // 통신이 돌아오면 대기 중인 평가를 보낸다
  function flush() { if (app.loggedIn && app.pending) Object.assign(app, { pending: false, submitted: true }); }
  const Screen = $derived(app.loggedIn ? screens[app.screen] : Login);
  $effect(() => { document.title = `${titles[app.loggedIn ? app.screen : 'login']} | 열차 모니터링 시안`; });
  $effect(() => { document.documentElement.dataset.text = app.textSize; });
</script>

<svelte:window ononline={flush} onhashchange={() => { history.replaceState({ moved: true }, ''); read(); }} />

<a class="skip-link visually-hidden" href="#content" onclick={(e) => { e.preventDefault(); document.getElementById('content').focus(); }}>본문으로 건너뛰기</a>

<header class="sticky top-0 z-[1] border-b border-[var(--silver)] bg-background pt-[env(safe-area-inset-top)]">
  <div class="mx-auto flex min-h-16 max-w-xl flex-wrap items-center justify-between gap-2 px-4 py-2">
    <p class="m-0 min-w-0 flex-1 font-bold">열차 모니터링 <span class="text-sm font-normal text-muted-foreground">시안</span></p>
    <div class="flex items-center gap-1">
      <ThemeToggle />
      {#if app.loggedIn}<Drawer />{/if}
    </div>
  </div>
</header>
{#if app.loggedIn}<AccountBar width="max-w-xl" name="홍길동" role="평가자" onlogout={askLogout} />{/if}

<main id="content" tabindex="-1" class="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-4 pb-24">
  <Screen />
  <!-- 로그인 전에는 메뉴가 없어 '시스템'까지 고르는 곳을 여기에 둔다 -->
  {#if !app.loggedIn}<div class="rule mt-4"><ThemeSwitch /></div>{/if}
</main>

<!-- 알림 영역은 하나만 둔다(accessibility 지침 8) -->
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if app.status}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">✓ {app.status}</p>{/if}
</div>

<dialog bind:this={logoutDialog} aria-labelledby="logout-title" class="sheet">
  <h1 id="logout-title">로그아웃할까요?</h1>
  {#if warn.pending}<p><strong>제출 대기 {warn.pending}건</strong>은 아직 서버에 없습니다. 삭제하면 제출되지 않습니다.</p>{/if}
  {#if warn.other}<p>작성 중이거나 보내지 않은 내용이 있습니다.</p>{/if}
  {#if warn.pending || warn.other}
    <p>로그아웃하면 <strong>이 휴대폰에서 삭제되며 되돌릴 수 없습니다.</strong></p>
  {:else}
    <p>로그아웃하면 이 휴대폰의 내용은 지워집니다. 서버에 있는 것은 다음에 로그인하면 다시 보입니다.</p>
    <p>다시 로그인하려면 새 접속 코드가 필요합니다.</p>
  {/if}
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => { if (e.submitter?.value === 'ok') logout(); }}>
    <Button type="submit" value="cancel" size="lg" autofocus>취소</Button>
    <Button type="submit" value="ok" size="lg" variant={warn.pending || warn.other ? 'destructive' : 'outline'}>{warn.pending || warn.other ? '삭제하고 로그아웃' : '로그아웃'}</Button>
  </form>
</dialog>
