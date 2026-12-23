<script>
  // navbar 지침: 가로로 다 들어가면 펼치고, 아니면 popover 메뉴
  import { Button } from '$lib/components/ui/button';
  import Icon from '$lib/components/app/Icon.svelte';
  import ThemeToggle from '$lib/components/app/ThemeToggle.svelte';
  import { ui } from './data.svelte.js';
  const links = [['dashboard', 'home', '대시보드'], ['list', 'clipboard-check', '평가 목록'], ['surveys', 'edit-pencil', '설문'], ['inquiries', 'chat-bubble', '문의'], ['export', 'download', '내보내기'], ['notices', 'megaphone', '공지'], ['cohorts', 'calendar', '기수'], ['accounts', 'user', '계정']];
  let header, row, menu = $state();

  $effect(() => {
    if (!menu) return; // 로그인 전에는 메뉴가 없다
    let last = 0;
    function measure() {
      const open = menu.matches(':popover-open');
      header.classList.add('is-wide');
      menu.removeAttribute('popover');
      const fits = row.scrollWidth <= row.clientWidth;
      if (!fits) {
        header.classList.remove('is-wide');
        menu.setAttribute('popover', 'auto');
        if (open) menu.showPopover();
      }
    }
    const ro = new ResizeObserver(() => {
      if (header.classList.contains('is-wide') || header.offsetWidth > last || !last) measure();
      last = header.offsetWidth;
    });
    ro.observe(header);
    return () => ro.disconnect();
  });
</script>

<header bind:this={header} class={['admin-bar sticky top-0 z-[3] pt-[env(safe-area-inset-top)]', { op: ui.role === '운영자' }]}>
  <div bind:this={row} class="mx-auto flex max-w-6xl min-h-16 items-center justify-between gap-2 px-4 py-2 *:shrink-0 *:whitespace-nowrap">
    <p class="brand m-0 font-bold">열차 모니터링 <span class="admin-chip">{ui.role || '관리자'}</span> <span class="text-sm font-normal text-muted-foreground">시안</span></p>
    <div class="flex items-center gap-1">
    <ThemeToggle />
    {#if ui.role}
    <nav aria-label="주 메뉴">
      <Button variant="outline" class="menu-button" popovertarget="site-menu" aria-controls="site-menu"><Icon name="menu" />메뉴</Button>
      <ul bind:this={menu} id="site-menu" class="site-menu list-none" popover="auto" role="list">
        {#each links as [id, icon, label]}
          <li><a href="#{id}" aria-current={ui.screen === id || (id === 'list' && ui.screen === 'detail') || (id === 'surveys' && (ui.screen === 'editor' || ui.screen === 'results')) ? 'page' : undefined} onclick={() => menu.matches('[popover]:popover-open') && menu.hidePopover()}><Icon name={icon} />{label}</a></li>
        {/each}
      </ul>
    </nav>
    {/if}
    </div>
  </div>
</header>
