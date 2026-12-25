<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { findQuestion, slot, type Survey } from '../survey/schema';
  import { summarize } from '../survey/summary';
  import { evaluationName } from '../screen/time';
  import { run, startSync } from './scheduler';
  import { link, sync } from './state.svelte';
  import type { Ticket } from '../survey/ticket';
  import { markSeen, type Problem } from './sync';
  import { db, getSurvey, type Evaluation } from '../storage/db';
  import { status } from '../storage/status.svelte';

  const snapshot = $derived(sync.value);
  const troubled = $derived(!!snapshot && (snapshot.problems.length > 0 || snapshot.conflicts.length > 0));
  let heading: HTMLHeadingElement;

  const text = $derived(
    status.error ? '휴대폰에 저장하지 못한 내용이 있어 전송이 끝나지 않았습니다. 저장 경고를 확인해 주세요.'
    : !snapshot || !snapshot.total && !snapshot.pending && !troubled ? '보낼 내용이 없습니다.'
    : link.sending && snapshot.pending ? '휴대폰에 저장됨 · 보내는 중…'
    : snapshot.pending && link.error === 'offline' ? '휴대폰에 저장됨 · 인터넷이 연결되면 보냅니다.'
    : link.error === 'login' ? '휴대폰에 저장됨 · 다시 로그인하면 보냅니다.'
    : link.error === 'denied' ? '휴대폰에 저장됨 · 서버가 이 계정의 요청을 받지 않았습니다. 담당자에게 알려 주세요.'
    : snapshot.pending && link.error === 'server' ? '휴대폰에 저장됨 · 서버에 연결하지 못했습니다. 잠시 뒤 다시 보냅니다.'
    : link.error === 'local' ? '휴대폰 저장 공간을 읽지 못해 보내지 못했습니다. 앱을 닫았다가 다시 열어 주세요.'
    : snapshot.pending ? '휴대폰에 저장됨 · 곧 보냅니다.'
    : snapshot.problems.length ? '보내지 못한 것이 있습니다. 내용은 휴대폰에 남아 있습니다.'
    : '서버에 보관됨'
  );
  // 입력할 때마다 읽어 주지 않도록 끝난 상태만 알린다
  const announced = $derived(link.sending || (snapshot?.pending && !link.error) ? '' : text);

  // 알림에 붙일 평가·문항 이름
  let names = $state.raw(new Map<string, { evaluation: Evaluation; survey?: Survey; ticket?: Ticket }>());
  $effect(() => {
    const ids = [...new Set([...(snapshot?.problems ?? []), ...(snapshot?.conflicts ?? [])].map((p) => p.evaluationId))];
    if (!ids.length) return;
    Promise.all(ids.map(async (id) => {
      const evaluation = await db.evaluations.get(id);
      const ticket = (await db.answers.get([id, 'ticket', 'ticket']))?.value as Ticket | undefined;
      return evaluation && ([id, { evaluation, ticket, survey: await getSurvey(evaluation.surveyId, evaluation.surveyVersion) }] as const);
    })).then((all) => (names = new Map(all.filter((e) => !!e))), () => {});
  });

  function label(item: { evaluationId: string; stageId?: string; questionId?: string }, photo = false): string {
    const found = names.get(item.evaluationId);
    const at = found?.survey && item.stageId && item.questionId ? findQuestion(found.survey, item.stageId, item.questionId) : undefined;
    const what = at ? `${at.stage.name} · ${at.question.label}${photo ? ' 사진' : ''}` : photo ? '사진' : item.questionId;
    const started = found ? `${evaluationName(found.ticket, found.evaluation.createdAt)} 평가` : '평가';
    return what ? `${what} (${started})` : started;
  }

  /** 다른 값을 화면의 검수 요약과 같은 말로 */
  function shown(item: { evaluationId: string; stageId: string; questionId: string }, value: unknown): string {
    const survey = names.get(item.evaluationId)?.survey;
    const found = survey && findQuestion(survey, item.stageId, item.questionId);
    if (!found) return JSON.stringify(value);
    const { stage, question } = found;
    const only = { ...survey!, stages: [{ ...stage, id: item.stageId, when: undefined, repeatable: false, questions: [question] }] };
    return summarize(only, { [slot(item.stageId, item.questionId)]: value }, [])[0].rows.map((r) => (question.type === 'ticket' ? `${r.label} ${r.text}` : r.text)).join(', ');
  }

  const reasons: Record<string, string> = {
    evaluation_deleted: '서버에서 삭제된 평가라 더 보내지 않습니다.',
    photo_deleted: '서버에서 삭제된 사진이라 보내지 않습니다.',
    deleted_elsewhere: '다른 기기에서 삭제한 사진이라 보내지 않습니다. 필요 없으면 여기서도 지우고, 필요하면 지운 뒤 다시 넣어 주세요.',
    unreadable_photo: '이 사진은 줄여 저장하지 못해 위치정보를 지우지 못했습니다. 그래서 보내지 않습니다. 「지금 보내기」로도 안 되면 지우고 JPG 사진을 다시 넣어 주세요.',
    too_large: '크기가 너무 커서 보낼 수 없습니다.',
    unsupported_type: '보낼 수 없는 사진 형식입니다.',
    too_many_photos: '이 평가의 사진이 너무 많아 보낼 수 없습니다.',
    missing_required: '빠졌거나 잘못 적은 항목이 있어 서버가 받지 않았습니다.',
    definition_too_large: '설문이 너무 커서 서버가 받지 않았습니다. 관리자에게 알려 주세요.',
    evaluation_reviewed: '확정·불인정이 끝난 평가라 고친 내용은 서버에 반영되지 않습니다.',
    account_inactive_new_content: '계정이 비활성화된 뒤에 쓴 내용이라 받지 않았습니다. 운영자가 계정을 다시 활성화하면 「지금 보내기」로 보낼 수 있습니다.'
  };
  const reason = (p: Problem) => reasons[p.code] ?? `서버가 받지 않았습니다. (${p.code})`;

  async function seen(key: string) {
    await markSeen(key);
    heading.focus();
  }

  /** 머리글의 버튼에서 부른다 */
  export function reveal() {
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }

  onMount(startSync);
</script>

<section class={['flex flex-col gap-3', troubled ? 'rule-danger' : 'rule']} aria-labelledby="sync-title">
  <h2 id="sync-title" class="m-0 scroll-mt-4" tabindex="-1" bind:this={heading}>전송</h2>
  <p class="m-0 font-bold">{text}</p>
  <p class="sr-only" role="status">{announced}</p>
  {#if snapshot?.problems.length}
    <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each snapshot.problems as p (p.key)}
        <li class="rule">
          <span class="with-icon font-bold"><Icon svg={warningIcon} />{label(p, p.photo)}</span>
          {reason(p)} 내용은 휴대폰에 남아 있습니다.
        </li>
      {/each}
    </ul>
  {/if}
  {#if snapshot?.conflicts.length}
    <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each snapshot.conflicts as c (c.key)}
        <li class="rule flex flex-col gap-2">
          <span class="with-icon font-bold"><Icon svg={warningIcon} />{label(c)}</span>
          {#if c.kind === 'pulled'}
            <span>서버의 새 답으로 바꿨습니다(다른 기기에서 고친 답일 수 있습니다). 휴대폰에 있던 답은 아래와 같습니다. 그 답이 맞으면 다시 적어 주세요.</span>
            <span class="whitespace-pre-wrap">지금 답: {shown(c, c.value)}</span>
            <span class="whitespace-pre-wrap">이전 답: {shown(c, c.mine)}</span>
          {:else if c.kind === 'overwritten'}
            <span>서버에는 다른 기기의 답이 적용돼 있습니다. 두 답 모두 보관됩니다. 휴대폰의 답으로 바꾸려면 답을 다시 고쳐 주세요.</span>
            <span class="whitespace-pre-wrap">서버의 답: {shown(c, c.value)}</span>
            <span class="whitespace-pre-wrap">휴대폰의 답: {shown(c, c.mine)}</span>
          {:else if c.kind === 'displaced'}
            <span>다른 기기에서 쓴 답이 있었습니다. 서버에는 이 휴대폰의 답이 적용됐고, 이전 답도 보관됩니다.</span>
            <span class="whitespace-pre-wrap">이전 답: {shown(c, c.value)}</span>
          {:else}
            <span>서버에는 이 휴대폰에서 더 나중에 보낸 것으로 기록된 답이 남아 있어, 지금 답이 적용되지 않았습니다. 담당자에게 알려 주세요.</span>
            <span class="whitespace-pre-wrap">휴대폰의 답: {shown(c, c.value)}</span>
          {/if}
          <Button variant="outline" class="self-start" onclick={() => seen(c.key)}>확인<span class="sr-only">: {label(c)}</span></Button>
        </li>
      {/each}
    </ul>
  {/if}
  <Button size="lg" variant="outline" aria-disabled={link.sending} onclick={() => run(true)}>지금 보내기</Button>
</section>
