<script lang="ts">
  // 누구로 로그인했는지와 로그아웃을 머리글 아래에 둔다. 다시 로그인이 필요하면 여기에서 알린다.
  import { onMount, tick } from 'svelte';
  import { Button } from '../ui/button';
  import { draftCount } from './drafts';
  import { logOut, takeNotice, unsent } from './session';
  import { session } from './state.svelte';
  import Menu from '../talk/Menu.svelte';

  /** 관리자 화면은 넓은 틀을 쓰고, 운영자는 색을 더한다 */
  let { width = 'max-w-xl', class: extra = '' }: { width?: string; class?: string } = $props();
  const roles = { evaluator: '평가자', admin: '관리자', operator: '운영자' };
  const account = $derived(session.account?.userId ? session.account : undefined);
  let dialog = $state<HTMLDialogElement>();
  let warn = $state<{ queued: number; other: number; texts: number; surveys: number; drafts: number; unsaved: boolean; unknown?: boolean }>({ queued: 0, other: 0, texts: 0, surveys: 0, drafts: 0, unsaved: false });

  /** 로그인하면서 원격 로그아웃 지시를 따랐다 */
  let wiped = $state(false);
  onMount(() => void (wiped = takeNotice() === 'remote'));

  /** 지워지면 되돌릴 수 없는 것이 있다. 없어도 로그아웃은 항상 확인한다. */
  const losing = $derived(!!(warn.queued || warn.other || warn.texts || warn.surveys || warn.drafts || warn.unsaved || warn.unknown));

  async function ask() {
    // 읽지 못하면 없다고 하지 않고 묻는다
    warn = await unsent().catch(() => ({ queued: 0, other: 0, texts: 0, surveys: 0, drafts: draftCount(account?.userId), unsaved: false, unknown: true }));
    await tick();
    dialog?.showModal();
  }
</script>

{#if account}
  <div class={['border-b border-[var(--silver)]', extra]}>
    <div class={['mx-auto flex flex-wrap items-center justify-between gap-x-2 px-4', width]}>
      {#if account.role === 'evaluator'}<Menu />{/if}
      <!-- 평가자는 메뉴·로그아웃 한 줄, 이름 한 줄. 좁은 화면에서도 자리가 바뀌지 않는다 -->
      <p class={['m-0 min-w-0', account.role === 'evaluator' && 'order-last w-full pb-2']}><span class="visually-hidden">로그인한 계정: </span><strong>{account.name}</strong> · {roles[account.role]}</p>
      <Button variant="ghost" class="-me-4 ms-auto" onclick={ask}>로그아웃</Button>
    </div>
  </div>
  <!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
  <div class={['mx-auto px-4', width]} role="status">
    {#if wiped}<p class="rule-danger mt-3 mb-0 font-bold">운영자의 원격 로그아웃에 따라 이 휴대폰에 있던 내용을 삭제했습니다.</p>{/if}
    {#if session.needLogin}
      <div class="rule-danger mt-3 flex flex-col gap-2">
        <p class="m-0 font-bold">{session.needLogin === 'inactive' ? '계정이 비활성 상태라 보내지 못합니다. 운영자에게 알려 주세요.' : '로그인이 만료됐습니다. 다시 로그인해야 서버로 보냅니다.'}</p>
        <p class="m-0">작성은 계속할 수 있고, 내용은 휴대폰에 남습니다.</p>
        <Button size="lg" variant="outline" onclick={() => (session.asking = true)}>다시 로그인</Button>
      </div>
    {/if}
  </div>

  <dialog bind:this={dialog} class="sheet" aria-labelledby="logout-title" aria-describedby="logout-text">
    <h1 id="logout-title" class="mt-0 text-xl">로그아웃할까요?</h1>
    <div id="logout-text">
      {#if warn.queued}<p><strong>제출 대기 {warn.queued}건</strong>은 아직 서버에 없습니다. 삭제하면 제출되지 않습니다.</p>{/if}
      {#if warn.other}<p>작성 중이거나 보내지 않은 내용이 있는 평가가 <strong>{warn.other}건</strong> 있습니다.</p>{/if}
      {#if warn.texts}<p>아직 보내지 않은 문의·답장·공지 글이 <strong>{warn.texts}건</strong> 있습니다.</p>{/if}
      {#if warn.surveys}<p>제출하지 않은 설문 답이 있는 설문이 <strong>{warn.surveys}건</strong> 있습니다.</p>{/if}
      {#if warn.drafts}<p>저장하지 않은 설문 수정이 <strong>{warn.drafts}건</strong> 있습니다.</p>{/if}
      {#if warn.unsaved}<p>아직 휴대폰에도 저장하지 못한 입력이 있습니다.</p>{/if}
      {#if warn.unknown}<p>보내지 않은 내용이 있는지 확인하지 못했습니다.</p>{/if}
      {#if losing}
        <p>로그아웃하면 <strong>이 휴대폰에서 삭제되며 되돌릴 수 없습니다.</strong></p>
      {:else}
        <p>로그아웃하면 이 휴대폰의 내용은 지워집니다. 서버에 있는 것은 다음에 로그인하면 다시 보입니다.</p>
        <p>다시 로그인하려면 새 접속 코드가 필요합니다.</p>
      {/if}
    </div>
    <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && logOut()}>
      <Button type="submit" value="cancel" size="lg" autofocus>취소</Button>
      <Button type="submit" value="ok" size="lg" variant={losing ? 'destructive' : 'outline'}>{losing ? '삭제하고 로그아웃' : '로그아웃'}</Button>
    </form>
  </dialog>
{/if}
