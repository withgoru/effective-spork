<script lang="ts">
  // 문의 목록, 새 문의, 대화와 답장. 평가자와 관리자가 함께 쓴다(시안 screens·admin/Inquiries).
  import backIcon from 'iconoir/icons/regular/arrow-left.svg?raw';
  import checkIcon from 'iconoir/icons/regular/check.svg?raw';
  import editIcon from 'iconoir/icons/regular/edit-pencil.svg?raw';
  import chevron from 'iconoir/icons/regular/nav-arrow-right.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { startHere } from '../staff/ui.svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import Compose from './Compose.svelte';
  import Fresh from './Fresh.svelte';
  import { live } from './live.svelte';
  import Queued from './Queued.svelte';
  import { go } from './route.svelte';
  import { ask, evaluators, fetchEvaluators, fetchInquiries, fetchThread, inquiries, reply, shortTime, thread, type Inquiry, type Message } from './store';

  /** 없으면 목록, 'new'면 새 글, 아니면 그 대화 */
  let { id = '', staff = false }: { id?: string; staff?: boolean } = $props();
  const list = live(() => inquiries);
  const open = live(() => {
    const wanted = id;
    return () => thread(wanted);
  });
  const people = live(() => evaluators);
  /** 되돌린 글을 글 칸이 다시 읽게 한다 */
  let reload = $state(0);
  const awaitingMe = (q: Inquiry) => q.awaiting === (staff ? 'staff' : 'evaluator');
  const sorted = $derived(staff ? [...(list.value ?? [])].sort((a, b) => Number(awaitingMe(b)) - Number(awaitingMe(a))) : (list.value ?? []));
  const status = (q: Inquiry) =>
    q.queued ? '아직 보내지 않음' : staff ? (awaitingMe(q) ? '답변 필요' : '답변 완료') : awaitingMe(q) ? '새 글이 왔습니다' : '답변을 기다립니다';
  const author = (m: Message) => (m.mine ? '나' : m.from === 'staff' ? (m.authorName ?? '관리자') : (open.value?.evaluatorName ?? '평가자'));
</script>

{#if !id}
  <h1 class="m-0" tabindex="-1" {@attach startHere}>문의</h1>
  <p class="m-0 text-muted-foreground">{staff ? '평가자와 주고받는 글입니다. 익명이 아닙니다.' : '관리자에게 묻는 곳입니다. 이름이 함께 보입니다.'}</p>
  <Button size="lg" class={staff ? 'self-start' : ''} href="#inquiries/new"><Icon svg={editIcon} />{staff ? '평가자에게 새로 묻기' : '새 문의 쓰기'}</Button>
  <Fresh fetch={fetchInquiries} />
  <ul class="m-0 flex list-none flex-col border-t border-[var(--silver)] p-0" role="list">
    {#each sorted as q (q.id)}
      <li>
        <Button variant="row" size="lg" href="#inquiries/{q.id}">
          <span class="flex min-w-0 flex-col">
            <span class="text-lg">{q.title}</span>
            <span class={['with-icon text-sm', awaitingMe(q) || q.queued ? 'font-bold' : 'font-normal text-muted-foreground']}>
              {#if q.queued || (staff && awaitingMe(q))}<Icon svg={warningIcon} />{:else if awaitingMe(q)}<Icon svg={checkIcon} />{/if}
              <span>{staff ? `${q.evaluatorName ?? '평가자'} · ` : ''}{status(q)} · {shortTime(q.lastMessageAt)}</span>
            </span>
          </span>
          <Icon svg={chevron} />
        </Button>
      </li>
    {:else}
      <li class="py-3">아직 문의가 없습니다.</li>
    {/each}
  </ul>
{:else}
  <Button variant="ghost" class="self-start" href="#inquiries"><Icon svg={backIcon} />문의 목록</Button>
  <div class="flex w-full max-w-2xl flex-col gap-4">
    {#if id === 'new'}
      <h1 class="m-0" tabindex="-1" {@attach startHere}>{staff ? '평가자에게 새로 묻기' : '새 문의'}</h1>
      {#if staff}<Fresh fetch={fetchEvaluators} />{/if}
      {#key reload}
        <Compose name="new" titled people={staff ? (people.value ?? []) : undefined}
          onsend={({ title, body, evaluatorId }, ids) => {
            const to = staff ? { id: evaluatorId, name: people.value?.find((p) => p.id === evaluatorId)?.name ?? '평가자' } : undefined;
            return () => ask('new', title, body, to, ids).done;
          }}
          onsent={(ids) => void go(`inquiries/${ids.id}`, true)} />
      {/key}
    {:else}
      <Fresh fetch={() => fetchThread(id)} />
      {#if open.value}
        {const q = $derived(open.value)}
        <h1 class="m-0" tabindex="-1" {@attach startHere}>{q.title}</h1>
        {#if staff}<p class="m-0">{q.evaluatorName ?? '평가자'}</p>{/if}
        <ol class="m-0 flex list-none flex-col border-t border-[var(--silver)] p-0" role="list">
          {#each q.messages as m (m.id)}
            <li class={['border-b border-[var(--silver)] py-3', m.mine ? 'ps-6' : 'pe-6']}>
              <p class="m-0 font-bold">{author(m)} <span class="text-sm font-normal text-muted-foreground">{shortTime(m.createdAt)}</span></p>
              <p class="m-0 whitespace-pre-line">{m.body}</p>
              {#if m.queued}
                <Queued item={m.queued} onback={() => { reload++; if (m.queued!.kind === 'inquiry') void go('inquiries/new', true); }} />
              {/if}
            </li>
          {/each}
        </ol>
        {#key `${id} ${reload}`}
          <Compose name="reply:{id}" label="답장" rows={3} onsend={({ body }, ids) => {
            const inquiryId = id;
            return () => reply(`reply:${inquiryId}`, inquiryId, body, ids);
          }} />
        {/key}
      {:else}
        <h1 class="m-0" tabindex="-1" {@attach startHere}>문의</h1>
        <p class="m-0" role="status">{open.value === null ? '휴대폰에 이 문의가 없습니다. 연결되면 받아 옵니다.' : '불러오는 중…'}</p>
      {/if}
    {/if}
  </div>
{/if}
