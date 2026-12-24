<script lang="ts">
  // 공지 쓰기, 보낸 공지, 누가 확인했는지(시안 admin/Notices). 보낸 공지는 고치거나 지울 수 없다.
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import Compose from '../talk/Compose.svelte';
  import Fresh from '../talk/Fresh.svelte';
  import { live } from '../talk/live.svelte';
  import Queued from '../talk/Queued.svelte';
  import { announce, evaluators, fetchEvaluators, fetchNotices, notices, readers, shortTime, type Notice } from '../talk/store';
  import Dialog from './Dialog.svelte';
  import Problem from './Problem.svelte';
  import { explain } from './api';
  import { startHere } from './ui.svelte';

  const list = live(() => notices);
  const people = live(() => evaluators);
  const count = $derived(people.value?.length ? `평가자 ${people.value.length}명` : '모든 평가자');
  let reload = $state(0);
  let sendDialog = $state<Dialog>(), readDialog = $state<Dialog>();
  let answer: ((ok: boolean) => void) | undefined;
  const confirm = () => new Promise<boolean>((resolve) => ((answer = resolve), sendDialog!.show()));

  let picked = $state.raw<Notice>();
  let users = $state.raw<Awaited<ReturnType<typeof readers>>>();
  let error = $state('');
  async function who(notice: Notice) {
    picked = notice;
    users = undefined;
    error = '';
    await tick();
    readDialog!.show();
    try {
      users = await readers(notice.id);
    } catch (e) {
      error = e instanceof Error && e.message === 'offline' ? '인터넷에 연결되면 볼 수 있습니다.' : explain(e);
    }
  }
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>공지</h1>
<section class="rule max-w-2xl" aria-labelledby="new-notice">
  <h2 id="new-notice" class="mt-0 text-lg">새 공지</h2>
  <p class="mt-0 text-muted-foreground">모든 계정에 보입니다. 보낸 뒤에는 고치거나 지울 수 없습니다.</p>
  {#key reload}
    <Compose name="notice" titled max={10000} {confirm} importantLabel="중요 공지 (평가자 화면에 창으로 뜨고, 확인할 때까지 남음)"
      onsend={({ title, body, important }, ids) => () => announce('notice', title, body, important, ids)} />
  {/key}
</section>

<section class="rule" aria-labelledby="sent">
  <h2 id="sent" class="mt-0 text-lg">보낸 공지</h2>
  <Fresh fetch={() => Promise.all([fetchNotices(), fetchEvaluators()])} />
  <ul class="m-0 flex list-none flex-col p-0" role="list">
    {#each list.value ?? [] as n (n.id)}
      <li class="border-b border-[var(--silver)] py-3">
        <h3 class="m-0">{n.important ? '[중요] ' : ''}{n.title}</h3>
        <p class="m-0 text-sm text-muted-foreground">{shortTime(n.createdAt)}{n.queued || n.readCount === undefined ? '' : ` · 확인 ${n.readCount}/${n.audienceCount}명`}</p>
        <details>
          <summary>내용</summary>
          <p class="mt-0 whitespace-pre-line">{n.body}</p>
        </details>
        {#if n.queued}
          <Queued item={n.queued} onback={() => reload++} />
        {:else}
          <Button variant="outline" onclick={() => who(n)}>확인한 사람<span class="visually-hidden">: {n.title}</span></Button>
        {/if}
      </li>
    {:else}
      <li class="py-3">보낸 공지가 없습니다.</li>
    {/each}
  </ul>
</section>

<Dialog bind:this={sendDialog} title="{count}에게 보낼까요?" onclose={() => answer?.(false)}>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && answer?.(true)}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">보내기</Button>
  </form>
</Dialog>

<Dialog bind:this={readDialog} title="확인한 사람">
  <p class="mt-0 font-bold">{picked?.title}</p>
  <Problem text={error} />
  {#if users}
    <p>{users.filter((u) => u.readAt).length}/{users.length}명 확인</p>
    <ul class="m-0 list-none p-0" role="list">
      {#each [...users].sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt)) as u (u.userId)}
        <li class="border-b border-[var(--silver)] py-2">{u.name} · {#if u.readAt}확인 {shortTime(u.readAt)}{:else}<strong>확인 전</strong>{/if}</li>
      {/each}
    </ul>
  {:else if !error}
    <p role="status">불러오는 중…</p>
  {/if}
  <form method="dialog" class="actions"><Button type="submit" variant="outline">닫기</Button></form>
</Dialog>
