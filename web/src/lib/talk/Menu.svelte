<script lang="ts">
  // 평가자의 햄버거 메뉴. navigation-drawer 지침 구현(mockups/app의 Drawer).
  import chatIcon from 'iconoir/icons/regular/chat-bubble.svg?raw';
  import homeIcon from 'iconoir/icons/regular/home.svg?raw';
  import megaphoneIcon from 'iconoir/icons/regular/megaphone.svg?raw';
  import surveyIcon from 'iconoir/icons/regular/page-edit.svg?raw';
  import { surveyList } from '../general/store';
  import menuIcon from 'iconoir/icons/regular/menu.svg?raw';
  import closeIcon from 'iconoir/icons/regular/xmark.svg?raw';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { live } from './live.svelte';
  import { route } from './route.svelte';
  import { inquiries, notices } from './store';
  import './talk.css';

  const uid = $props.id();
  const noticeList = live(() => notices);
  const inquiryList = live(() => inquiries);
  const unread = $derived((noticeList.value ?? []).filter((n) => !n.readAt && !n.queued).length);
  const answered = $derived((inquiryList.value ?? []).filter((q) => q.awaiting === 'evaluator' && !q.queued).length);
  const surveys = live(() => surveyList);
  const waiting = $derived((surveys.value ?? []).filter((s) => !s.answered && !s.closed).length);
  const screen = $derived(route.hash.split('/')[0]);
  const links = $derived([['home', homeIcon, '홈', ''], ['notices', megaphoneIcon, '공지사항', unread ? `확인 전 ${unread}건` : ''], ['inquiries', chatIcon, '문의', answered ? `답변 ${answered}건` : ''], ['surveys', surveyIcon, '설문', waiting ? `답할 설문 ${waiting}건` : '']]);

  let dialog: HTMLDialogElement, scroller: HTMLElement, sheet: HTMLElement;
  let open = $state(false);
  const supportsTarget = () => CSS.supports('scroll-initial-target', 'nearest');

  async function show() {
    dialog.showModal();
    if (!supportsTarget()) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    scroller.scrollTo({ left: 0, behavior: 'auto' });
  }
  const hide = () => scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });

  // 밀어서 닫은 것을 알아차린다. 지원하지 않는 브라우저에서는 배경의 짙기를 직접 맞춘다
  $effect(() => {
    const min = 1 / window.innerWidth;
    const observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1)!;
      if (last.intersectionRatio < min && open) {
        dialog?.close();
        open = false;
      }
      if (last.intersectionRatio >= 0.99) open = true;
    }, { root: dialog, threshold: [min, 0.99] });
    observer.observe(sheet);
    const fallback = () => {
      if (!CSS.supports('animation-timeline: scroll()')) dialog.style.setProperty('--drawer-backdrop', String(1 - scroller.scrollLeft / sheet.offsetWidth));
    };
    scroller.addEventListener('scroll', fallback);
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', fallback);
    };
  });
</script>

<Button variant="ghost" class="-ms-4" aria-haspopup="dialog" aria-controls={uid} onclick={show}>
  <Icon svg={menuIcon} />메뉴{#if unread}<span class="badge" aria-hidden="true">{unread}</span><span class="sr-only">, 확인 전 공지 {unread}건</span>{/if}
</Button>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="drawer" id={uid} aria-label="메뉴" bind:this={dialog}
  onclick={(e) => { if (sheet && !sheet.contains(e.target as Node)) hide(); }}
  oncancel={(e) => { if (e.cancelable) { e.preventDefault(); hide(); } }}
  onclose={() => (open = false)}>
  <div class="drawer-scroller" bind:this={scroller}>
    <div class="drawer-sheet flex flex-col gap-4" bind:this={sheet}>
      <!-- svelte-ignore a11y_autofocus (navigation-drawer 지침: 닫기에 초점) -->
      <Button variant="outline" onclick={hide} autofocus><Icon svg={closeIcon} />닫기</Button>
      <nav aria-label="주 메뉴">
        <ul class="m-0 flex list-none flex-col p-0" role="list">
          {#each links as [id, icon, label, note] (id)}
            <li>
              <Button variant="row" size="lg" href="#{id}" class="justify-start aria-[current=page]:font-bold aria-[current=page]:text-primary"
                aria-current={(screen || 'home') === id ? 'page' : undefined} onclick={() => dialog?.close()}>
                <Icon svg={icon} /><span class="flex flex-col">{label}{#if note}<span class="text-sm">{note}</span>{/if}</span>
              </Button>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
  </div>
</dialog>
