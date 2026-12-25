<script lang="ts">
  // navbar 지침: 한 개의 nav. 가로로 다 들어가면 펼치고, 아니면 popover 메뉴.
  import calendarIcon from 'iconoir/icons/regular/calendar.svg?raw';
  import listIcon from 'iconoir/icons/regular/clipboard-check.svg?raw';
  import dashboardIcon from 'iconoir/icons/regular/stats-up-square.svg?raw';
  import downloadIcon from 'iconoir/icons/regular/download.svg?raw';
  import editIcon from 'iconoir/icons/regular/edit-pencil.svg?raw';
  import chatIcon from 'iconoir/icons/regular/chat-bubble.svg?raw';
  import megaphoneIcon from 'iconoir/icons/regular/megaphone.svg?raw';
  import surveyIcon from 'iconoir/icons/regular/page-edit.svg?raw';
  import menuIcon from 'iconoir/icons/regular/menu.svg?raw';
  import userIcon from 'iconoir/icons/regular/user.svg?raw';
  import DisplaySettings from '../screen/DisplaySettings.svelte';
  import SkipLink from '../screen/SkipLink.svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';

  /** 평가 작성 화면에는 그 화면의 머리글이 따로 있어, 따라다니지 않고 밝기 버튼도 두지 않는다 */
  let { screen, operator }: { screen: string; operator: boolean } = $props();
  const writing = $derived(screen === 'write');
  const links = [['dashboard', dashboardIcon, '대시보드'], ['list', listIcon, '평가 목록'], ['surveys', surveyIcon, '설문'], ['inquiries', chatIcon, '문의'], ['export', downloadIcon, '내보내기'], ['notices', megaphoneIcon, '공지'], ['cohorts', calendarIcon, '기수'], ['accounts', userIcon, '계정'], ['write', editIcon, '평가 작성']];
  let header: HTMLElement, row: HTMLElement, menu: HTMLElement;

  // class를 Svelte가 다시 쓰면 직접 붙인 것이 사라지므로 결과를 상태로도 둔다
  let wide = $state(false);
  function measure() {
    const open = menu.matches(':popover-open');
    header.classList.add('is-wide');
    menu.removeAttribute('popover');
    wide = row.scrollWidth <= row.clientWidth;
    if (!wide) {
      header.classList.remove('is-wide');
      menu.setAttribute('popover', 'auto');
      if (open) menu.showPopover();
    }
  }
  // 창의 너비, 글자 크기(화면 설정·글꼴), 머리글의 내용이 바뀌면 다시 잰다
  $effect(() => {
    writing;
    measure();
    const observer = new ResizeObserver(() => requestAnimationFrame(measure));
    for (const node of [header, ...row.querySelectorAll('.brand, nav a')]) observer.observe(node);
    document.fonts.ready.then(measure);
    return () => observer.disconnect();
  });
</script>

<!-- 배너는 하나다. 평가 작성 화면에는 그 화면의 머리글이 배너라, 여기는 이름 있는 구역이 된다 -->
<svelte:element this={writing ? 'section' : 'header'} bind:this={header} aria-label={writing ? '관리' : undefined} class={['admin-bar @container/bar pt-[env(safe-area-inset-top)]', { op: operator, stuck: !writing, 'is-wide': wide }]}>
  <SkipLink />
  <div bind:this={row} class="safe-x safe-wide mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-2 py-2 *:shrink-0 *:whitespace-nowrap">
    <p class="brand m-0 font-bold"><span class="@max-[20.5em]/bar:sr-only">열차 모니터링</span> <span class="admin-chip whitespace-nowrap">{operator ? '운영자' : '관리자'}</span></p>
    <div class="flex items-center gap-2">
      {#if !writing}<div class="whitespace-normal"><DisplaySettings /></div>{/if}
      <nav aria-label="관리 메뉴">
        <Button variant="outline" class="menu-button" popovertarget="staff-menu"><Icon svg={menuIcon} />메뉴</Button>
        <ul bind:this={menu} id="staff-menu" class="site-menu m-0 list-none" popover="auto" role="list">
          {#each links as [id, icon, label] (id)}
            <li><a href="#{id}" aria-current={screen === id || (id === 'list' && screen === 'detail') || (id === 'surveys' && (screen === 'survey' || screen === 'general')) ? 'page' : undefined} onclick={() => menu.matches('[popover]:popover-open') && menu.hidePopover()}><Icon svg={icon} />{label}</a></li>
          {/each}
        </ul>
      </nav>
    </div>
  </div>
</svelte:element>
