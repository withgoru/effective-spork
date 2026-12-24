<script lang="ts">
  // 공지 쓰기·예약, 보낸 공지의 수정·삭제, 누가 확인했는지(시안 admin/Notices).
  import { tick } from 'svelte';
  import { save } from '../screen/writes';
  import { run } from '../sync/scheduler';
  import { Button } from '../ui/button';
  import Compose from '../talk/Compose.svelte';
  import Fresh from '../talk/Fresh.svelte';
  import { live } from '../talk/live.svelte';
  import Queued from '../talk/Queued.svelte';
  import { announce, discardDraft, editingNotices, editNotice, evaluators, fetchEvaluators, fetchNotices, fromKorea, koreaTime, moveDraft, notices, orphans, readers, removeNotice, toKorea, type Notice } from '../talk/store';
  import Dialog from './Dialog.svelte';
  import Problem from './Problem.svelte';
  import { explain } from './api';
  import { request } from '../account/session';
  import { startHere } from './ui.svelte';

  const list = live(() => notices);
  const drafts = live(() => editingNotices);
  const lost = live(() => orphans);
  const people = live(() => evaluators);
  const count = $derived(people.value?.length ? `평가자 ${people.value.length}명` : '모든 평가자');
  let reload = $state(0);
  /** 고치는 칸을 연 공지 */
  let editing = $state('');
  /** 푸시를 켜지 않은 평가자. 연결해서 받은 때에만 보인다 */
  let unpushed = $state.raw<{ userId: string; name: string }[]>([]);
  async function fetchUnpushed() {
    const reply = await request('GET', '/push/missing');
    if (reply?.status === 200) unpushed = (reply.data as { users: typeof unpushed }).users;
  }
  const fetchAll = () => Promise.all([fetchNotices(), fetchEvaluators(), fetchUnpushed()]);

  let sendDialog = $state<Dialog>(), readDialog = $state<Dialog>(), removeDialog = $state<Dialog>(), discardDialog = $state<Dialog>();
  let answer: ((ok: boolean) => void) | undefined;
  let scheduledFor = $state('');
  async function confirm({ at }: { at: string }) {
    scheduledFor = at && koreaTime(fromKorea(at));
    await tick();
    return new Promise<boolean>((resolve) => ((answer = resolve), sendDialog!.show()));
  }

  let target = $state.raw<Notice>();
  async function ask(notice: Notice, dialog: Dialog) {
    target = notice;
    await tick();
    dialog.show();
  }
  async function remove() {
    const id = target!.id;
    if (editing === id) editing = '';
    if ((await save(() => removeNotice(id))).ok) void run();
  }
  async function discard() {
    await discardDraft(`edit:${target!.id}`);
    editing = '';
  }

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
  const describe = (n: Notice) =>
    n.scheduled
      ? `예약 · ${koreaTime(n.createdAt)} 발행 (한국 시간)`
      : `${koreaTime(n.createdAt)}${n.editedAt ? ' · 수정됨' : ''}${n.queued || n.readCount === undefined ? '' : ` · 확인 ${n.readCount}/${n.audienceCount}명`}`;
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>공지</h1>
<section class="rule max-w-2xl" aria-labelledby="new-notice">
  <h2 id="new-notice" class="mt-0 text-lg">새 공지</h2>
  <p class="mt-0 text-muted-foreground">모든 계정에 보입니다. 푸시 알림에는 제목과 내용을 넣지 않고, 새 공지가 있다고만 알립니다.</p>
  {#if unpushed.length}
    <details class="mb-3">
      <summary>푸시를 켜지 않은 평가자 {unpushed.length}명은 앱을 열어야 볼 수 있습니다.</summary>
      <p class="mt-0">{unpushed.map((u) => u.name).join(', ')}</p>
    </details>
  {/if}
  {#key reload}
    <Compose name="notice" titled schedulable max={10000} {confirm} importantLabel="중요 공지 (평가자 화면에 창으로 뜨고, 확인할 때까지 남음)"
      onsend={({ title, body, important, at }, ids) => () => announce('notice', title, body, important, ids, at ? fromKorea(at) : null)} />
  {/key}
</section>

{#if lost.value?.length}
  <section class="rule" aria-labelledby="lost">
    <h2 id="lost" class="mt-0 text-lg">삭제된 공지를 고치던 글</h2>
    <ul class="m-0 flex list-none flex-col p-0" role="list">
      {#each lost.value as o (o.item.key)}
        <li class="border-b border-[var(--silver)] py-3">
          <h3 class="m-0">{o.item.title}</h3>
          <p class="mt-0 whitespace-pre-line">{o.item.body}</p>
          {#if o.item.kind === 'edit'}
            <Queued item={o.item} onback={() => reload++} />
          {:else}
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" onclick={() => moveDraft(o.noticeId).then(() => reload++)}>새 공지 칸으로 옮기기</Button>
              <Button variant="destructive" onclick={() => discardDraft(`edit:${o.noticeId}`)}>버리기<span class="visually-hidden">: {o.item.title}</span></Button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<section class="rule" aria-labelledby="sent">
  <h2 id="sent" class="mt-0 text-lg">보낸 공지와 예약</h2>
  <Fresh fetch={fetchAll} every={60_000} />
  <ul class="m-0 flex list-none flex-col p-0" role="list">
    {#each list.value ?? [] as n (n.id)}
      <li class="border-b border-[var(--silver)] py-3" aria-labelledby="sent-{n.id}">
        <h3 id="sent-{n.id}" class="m-0">{n.important ? '[중요] ' : ''}{n.title}</h3>
        <p class="m-0 text-sm text-muted-foreground">{describe(n)}</p>
        <details>
          <summary>내용</summary>
          <p class="mt-0 whitespace-pre-line">{n.body}</p>
        </details>
        {#if n.queued}
          <Queued item={n.queued} onback={() => reload++} />
        {:else if n.pending}
          <Queued item={n.pending} onback={() => { reload++; editing = n.pending?.error === 'notice_deleted' ? '' : n.id; }} />
        {:else}
          {#if drafts.value?.has(n.id) && editing !== n.id}<p class="m-0 font-bold">고치던 글이 있습니다.</p>{/if}
          <div class="flex flex-wrap gap-2">
            {#if !n.scheduled}<Button variant="outline" onclick={() => who(n)}>확인한 사람<span class="visually-hidden">: {n.title}</span></Button>{/if}
            <Button variant="outline" aria-expanded={editing === n.id} onclick={() => (editing = editing === n.id ? '' : n.id)}>{editing === n.id ? '닫기' : '수정'}<span class="visually-hidden">: {n.title}</span></Button>
            <Button variant="destructive" onclick={() => ask(n, removeDialog!)}>{n.scheduled ? '예약 취소' : '삭제'}<span class="visually-hidden">: {n.title}</span></Button>
          </div>
          {#if editing === n.id}
            <div class="mt-3 flex max-w-2xl flex-col gap-3">
              {#key reload}
                <Compose name="edit:{n.id}" titled max={10000} send="고친 내용 보내기" schedulable={!!n.scheduled}
                  importantLabel="중요 공지" reconfirmLabel={n.scheduled ? undefined : '다시 확인받기 (이미 확인한 사람도 다시 확인)'}
                  start={{ title: n.title, body: n.body, important: n.important, at: n.scheduled ? toKorea(n.createdAt) : '', revision: n.revision }}
                  confirm={n.scheduled ? async ({ at }) => !!at || confirm({ at }) : undefined}
                  onsend={({ title, body, important, at, reconfirm, revision }, ids) => {
                    const id = n.id;
                    return () => editNotice(`edit:${id}`, id, { title, body, important, publishAt: at ? fromKorea(at) : null, reconfirm, revision }, ids);
                  }}
                  onsent={() => (editing = '')} />
              {/key}
              {#if drafts.value?.has(n.id)}<Button variant="outline" class="self-start" onclick={() => ask(n, discardDialog!)}>고친 것 버리기</Button>{/if}
            </div>
          {/if}
        {/if}
      </li>
    {:else}
      <li class="py-3">보낸 공지가 없습니다.</li>
    {/each}
  </ul>
</section>

<Dialog bind:this={sendDialog} title={scheduledFor ? `${scheduledFor}에 발행할까요?` : `${count}에게 보낼까요?`} onclose={() => answer?.(false)}>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && answer?.(true)}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">{scheduledFor ? '예약' : '보내기'}</Button>
  </form>
</Dialog>

<Dialog bind:this={removeDialog} title={target?.scheduled ? '예약을 취소할까요?' : '이 공지를 삭제할까요?'}>
  <p class="mt-0 font-bold">{target?.title}</p>
  <p>{target?.scheduled ? '발행하지 않고 삭제합니다.' : '모든 사람의 화면에서 사라집니다. 연결되지 않은 휴대폰에는 다음에 연결할 때까지 남습니다.'} 제목과 내용은 되돌릴 수 없습니다.{target && drafts.value?.has(target.id) ? ' 고치던 글도 함께 지웁니다.' : ''}</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && remove()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>그만두기</Button>
    <Button type="submit" value="ok" variant="destructive">삭제</Button>
  </form>
</Dialog>

<Dialog bind:this={discardDialog} title="고치던 글을 버릴까요?">
  <p class="mt-0">보낸 공지는 그대로 남습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && discard()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">버리기</Button>
  </form>
</Dialog>

<Dialog bind:this={readDialog} title="확인한 사람">
  <p class="mt-0 font-bold">{picked?.title}</p>
  <Problem text={error} />
  {#if users}
    <p>{users.filter((u) => u.readAt).length}/{users.length}명 확인</p>
    <ul class="m-0 list-none p-0" role="list">
      {#each [...users].sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt)) as u (u.userId)}
        <li class="border-b border-[var(--silver)] py-2">{u.name} · {#if u.readAt}확인 {koreaTime(u.readAt)}{:else}<strong>확인 전</strong>{/if}</li>
      {/each}
    </ul>
  {:else if !error}
    <p role="status">불러오는 중…</p>
  {/if}
  <form method="dialog" class="actions"><Button type="submit" variant="outline">닫기</Button></form>
</Dialog>
