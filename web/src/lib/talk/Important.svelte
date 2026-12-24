<script lang="ts" module>
  /** '나중에 보기'를 누른 공지. 앱을 다시 열 때까지 스스로 뜨지 않는다 */
  const later = new Set<string>();
</script>

<script lang="ts">
  // 처음 화면의 중요 공지(시안 screens/Home). 확인할 때까지 남고, 처음 볼 때는 창으로 띄운다.
  import { tick } from 'svelte';
  import checkIcon from 'iconoir/icons/regular/check-circle.svg?raw';
  import megaphoneIcon from 'iconoir/icons/regular/megaphone.svg?raw';
  import { session } from '../account/state.svelte';
  import { run } from '../sync/scheduler';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { live } from './live.svelte';
  import { confirmRead, notices, type Notice } from './store';

  const list = live(() => notices);
  const evaluator = $derived(!!session.account?.userId && session.account.role === 'evaluator');
  const unread = $derived(evaluator ? (list.value ?? []).filter((n) => n.important && !n.readAt) : []);
  let shown = $state.raw<Notice>();
  let dialog = $state<HTMLDialogElement>();

  async function show(notice: Notice) {
    shown = notice;
    await tick();
    // 다른 창이 떠 있으면 끼어들지 않는다. 화면의 항목은 남는다
    if (!dialog || document.querySelector('dialog:modal')) return;
    dialog.returnValue = '';
    dialog.showModal();
  }
  $effect(() => {
    const next = unread.find((n) => !later.has(n.id));
    if (next && !dialog?.open) void show(next);
  });
  async function closed() {
    const notice = shown;
    if (!notice) return;
    if (dialog!.returnValue === 'ok') {
      await confirmRead(notice.id);
      void run();
    } else later.add(notice.id);
  }
</script>

{#if unread.length}
  <section class="rule flex flex-col gap-2" aria-labelledby="important-title">
    <h2 id="important-title" class="with-icon m-0"><Icon svg={megaphoneIcon} />중요 공지 {unread.length}건</h2>
    <p class="m-0">{unread[0].title}</p>
    <Button size="lg" variant="outline" class="w-full" onclick={() => show(unread[0])}>공지 읽기</Button>
  </section>
{/if}

<dialog bind:this={dialog} class="sheet" aria-labelledby="popup-title" aria-describedby="popup-body" onclose={closed}>
  <h1 id="popup-title" class="mt-0 text-xl">{shown?.title}</h1>
  <p id="popup-body" class="whitespace-pre-line">{shown?.body}</p>
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => (dialog!.returnValue = (e.submitter as HTMLButtonElement).value)}>
    <Button type="submit" value="ok" size="lg" autofocus><Icon svg={checkIcon} />확인했습니다</Button>
    <Button type="submit" value="later" size="lg" variant="outline">나중에 보기</Button>
  </form>
</dialog>
