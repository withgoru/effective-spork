<script>
  import { Button } from '$lib/components/ui/button';
  import { app, go, saved } from '$lib/store.svelte.js';
  import Icon from './Icon.svelte';
  import ThemeSwitch from './ThemeSwitch.svelte';
  import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
  import { Label } from '$lib/components/ui/label';
  import { save } from '$lib/auth.js';
  function logout() { dialog.close(); open = false; save({}); app.loggedIn = false; go('home'); }
  let dialog, scroller, sheet, open = $state(false);
  const supportsTarget = CSS.supports('scroll-initial-target', 'nearest');

  async function show() {
    dialog.showModal();
    if (!supportsTarget) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    scroller.scrollTo({ left: 0, behavior: 'auto' });
  }
  const hide = () => scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });
  function nav(screen) { dialog.close(); open = false; go(screen); }

  $effect(() => {
    const min = 1 / window.innerWidth;
    const io = new IntersectionObserver((entries) => {
      const e = entries.at(-1);
      if (e.intersectionRatio < min && open) { dialog.close(); open = false; }
      if (e.intersectionRatio >= 0.99) open = true;
    }, { root: dialog, threshold: [min, 0.99] });
    io.observe(sheet);
    const fallback = () => { if (!CSS.supports('animation-timeline: scroll()')) dialog.style.setProperty('--drawer-backdrop', 1 - scroller.scrollLeft / sheet.offsetWidth); };
    scroller.addEventListener('scroll', fallback);
    return () => { io.disconnect(); scroller.removeEventListener('scroll', fallback); };
  });
</script>

<Button variant="outline" onclick={show} aria-expanded={open} aria-controls="drawer">
  <Icon name="menu" />메뉴
</Button>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="drawer" id="drawer" aria-label="메뉴" bind:this={dialog}
  onclick={(e) => { if (!sheet.contains(e.target)) hide(); }}
  oncancel={(e) => { if (e.cancelable) { e.preventDefault(); hide(); } }}
  onclose={() => (open = false)}>
  <div class="drawer-scroller" bind:this={scroller}>
    <div class="drawer-sheet flex flex-col gap-4" bind:this={sheet}>
      <Button variant="outline" onclick={hide} autofocus><Icon name="xmark" />닫기</Button>
      <nav aria-label="주 메뉴">
        <ul class="rows" role="list">
          {#each [['home', 'home', '홈'], ['notices', 'megaphone', '공지사항'], ['check', 'clipboard-check', '작성 중인 평가'], ['surveys', 'multiple-pages', '설문'], ['inquiries', 'chat-bubble', '문의']] as [id, icon, label]}
            <li><Button variant="row" size="lg" class="justify-start aria-[current=page]:font-bold aria-[current=page]:text-primary" aria-current={app.screen === id ? 'page' : undefined} onclick={() => nav(id)}><Icon name={icon} />{label}</Button></li>
          {/each}
        </ul>
      </nav>
      <fieldset class="m-0 flex flex-col border-0 p-0">
        <legend class="p-0 font-bold" id="textsize-legend">글자 크기</legend>
        <RadioGroup aria-labelledby="textsize-legend" bind:value={app.textSize} onValueChange={saved}>
          {#each [['normal', '보통'], ['large', '크게'], ['xlarge', '아주 크게']] as [v, label]}
            <div class="check-row">
              <RadioGroupItem id="textsize-{v}" value={v} />
              <Label for="textsize-{v}">{label}</Label>
            </div>
          {/each}
        </RadioGroup>
      </fieldset>
      <ThemeSwitch />
      <Button variant="outline" onclick={logout}>로그아웃</Button>
    </div>
  </div>
</dialog>
