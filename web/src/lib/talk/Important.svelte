<script lang="ts" module>
  /** '나중에 보기'를 누른 공지(다시 확인받는 판은 새것). 앱을 다시 열 때까지 스스로 뜨지 않는다 */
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
  import Fresh from './Fresh.svelte';
  import { confirmRead, fetchNotices, notices, type Notice } from './store';

  const list = live(() => notices);
  const evaluator = $derived(!!session.account?.userId && session.account.role === 'evaluator');
  const unread = $derived(evaluator ? (list.value ?? []).filter((n) => n.important && !n.readAt) : []);
  let shownId = $state('');
  // 창이 열린 동안 고치면 고친 내용이 보인다
  const shown = $derived(unread.find((n) => n.id === shownId));
  let dialog = $state<HTMLDialogElement>();
  const seen = (n: Notice) => `${n.id}:${n.confirmRevision}`;

  async function show(notice: Notice) {
    shownId = notice.id;
    await tick();
    // 다른 창이 떠 있으면 끼어들지 않는다. 화면의 항목은 남는다
    if (!dialog || document.querySelector('dialog:modal')) return;
    dialog.returnValue = '';
    dialog.showModal();
  }
  $effect(() => {
    // 열어 둔 공지가 삭제됐다
    if (dialog?.open && !shown) return dialog.close('gone');
    const next = unread.find((n) => !later.has(seen(n)));
    if (next && !dialog?.open) void show(next);
  });
  async function closed() {
    const notice = shown;
    if (!notice || dialog!.returnValue === 'gone') return;
    if (dialog!.returnValue === 'ok') {
      await confirmRead(notice.id, notice.revision);
      void run();
    } else later.add(seen(notice));
  }
</script>

<!-- 앱을 켜 둔 동안 예약한 공지의 시각이 되면 받아 온다 -->
{#if evaluator}<Fresh fetch={fetchNotices} every={60_000} quiet />{/if}

{#if unread.length}
  <section class="rule flex flex-col gap-2" aria-labelledby="important-title">
    <h2 id="important-title" class="with-icon m-0"><Icon svg={megaphoneIcon} />중요 공지 {unread.length}건</h2>
    <p class="m-0">{unread[0].title}</p>
    <Button size="lg" variant="outline" class="w-full" onclick={() => show(unread[0])}>공지 읽기</Button>
  </section>
{/if}

<dialog bind:this={dialog} class="sheet" aria-labelledby="popup-title" aria-describedby="popup-body" onclose={closed}>
  <h1 id="popup-title" class="mt-0 text-xl">{shown?.title}</h1>
  {#if shown?.editedAt}<p class="m-0 text-sm font-bold">수정됨</p>{/if}
  <p id="popup-body" class="whitespace-pre-line">{shown?.body}</p>
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => (dialog!.returnValue = (e.submitter as HTMLButtonElement).value)}>
    <Button type="submit" value="ok" size="lg" autofocus><Icon svg={checkIcon} />확인했습니다</Button>
    <Button type="submit" value="later" size="lg" variant="outline">나중에 보기</Button>
  </form>
</dialog>
