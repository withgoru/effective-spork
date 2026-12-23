<script>
  import { app, titles } from '$lib/store.svelte.js';
  import ThemeSwitch from '$lib/components/app/ThemeSwitch.svelte';
  import Drawer from '$lib/components/app/Drawer.svelte';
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
  const Screen = $derived(app.loggedIn ? screens[app.screen] : Login);
  $effect(() => { document.title = `${titles[app.loggedIn ? app.screen : 'login']} | 열차 모니터링 시안`; });
  $effect(() => { document.documentElement.dataset.text = app.textSize; });
</script>

<svelte:window onhashchange={() => { history.replaceState({ moved: true }, ''); read(); }} />

<a class="skip-link visually-hidden" href="#content" onclick={(e) => { e.preventDefault(); document.getElementById('content').focus(); }}>본문으로 건너뛰기</a>

<header class="sticky top-0 z-[1] border-b border-[var(--silver)] bg-background pt-[env(safe-area-inset-top)]">
  <div class="mx-auto flex min-h-16 max-w-xl flex-wrap items-center justify-between gap-2 px-4 py-2">
    <p class="m-0 font-bold">열차 모니터링 <span class="text-sm font-normal text-muted-foreground">시안</span></p>
    {#if app.loggedIn}<Drawer />{/if}
  </div>
</header>

<main id="content" tabindex="-1" class="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-4 pb-24">
  <Screen />
  <!-- 로그인 전에는 메뉴가 없어 여기에서 화면 모드를 바꾼다 -->
  {#if !app.loggedIn}<div class="rule mt-4"><ThemeSwitch /></div>{/if}
</main>

<!-- 알림 영역은 하나만 둔다(accessibility 지침 8) -->
<div role="status" class="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if app.status}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">✓ {app.status}</p>{/if}
</div>
