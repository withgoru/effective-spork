<script lang="ts">
  import { onMount } from 'svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import checkIcon from 'iconoir/icons/regular/check-circle.svg?raw';
  import xIcon from 'iconoir/icons/regular/xmark.svg?raw';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { NativeSelect } from '../ui/native-select';
  import { Textarea } from '../ui/textarea';
  import { when } from '../screen/time';
  import { slot, stageFor, stageOf } from '../survey/schema';
  import { summarize } from '../survey/summary';
  import { call, cohortsWithMembers, explain, isOperator, reasonNames, deadlineFlags, statusNames, users, type Cohort, type Detail, type Member, type Survey } from './api';
  import Dialog from './Dialog.svelte';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  let { id }: { id: string } = $props();
  const operator = $derived(isOperator());
  let detail = $state.raw<Detail>();
  let survey = $state.raw<Survey>();
  let groups = $state.raw<(Cohort & { members: Member[] })[]>([]);
  let names = $state.raw(new Map<string, string>());
  let error = $state(''), busy = $state(false);
  let chosen = $state('');
  let reasonCode = $state(''), reason = $state(''), why = $state('');
  let confirmDialog = $state<Dialog>(), rejectDialog = $state<Dialog>(), undoDialog = $state<Dialog>();

  /** 판정한 제출본, 없으면 최신 것 */
  const shown = $derived(detail?.submissions.find((s) => s.id === detail!.submissionId));
  const answers = $derived(Object.fromEntries((shown?.answers ?? []).map((a) => [slot(a.stageId, a.questionId), a.value])));
  const stages = $derived(survey && shown ? summarize(survey, answers, shown.photos) : []);
  const photos = $derived((shown?.photos ?? []).map((p, i) => {
    const stage = survey && stageOf(survey, stageFor(survey, p.questionId, p.stageId));
    const question = stage?.questions.find((q) => q.id === p.questionId);
    return { ...p, src: `/api/review/evaluations/${id}/photos/${p.id}/content`, label: `${question?.label ?? '사진'} ${i + 1}` };
  }));
  const cohort = $derived(groups.find((c) => c.id === detail?.cohortId));
  const choices = $derived(groups.filter((c) => c.members.some((m) => m.id === detail?.ownerId) && (operator || c.status !== 'ended')));
  // 이미 정한 기수를 옮기는 것과 종료한 기수에서 옮기는 것은 운영자만
  const movable = $derived(operator || !detail?.cohortId);

  function apply(next: Detail) {
    detail = next;
    chosen = next.cohortId ?? '';
  }
  async function load() {
    const next = await call<Detail>('GET', `/review/evaluations/${id}`);
    survey = await call<Survey>('GET', `/surveys/${next.surveyId}/versions/${next.surveyVersion}`);
    apply(next);
  }
  onMount(() => {
    Promise.all([load(), cohortsWithMembers(), users()]).then(
      ([, g, u]) => ((groups = g), (names = new Map(u.map((x) => [x.id, x.name])))),
      (e) => (error = explain(e))
    );
  });

  async function act(method: string, path: string, body: object, done: string) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      apply(await call<Detail>(method, `/review/evaluations/${id}/${path}`, body));
      announcer.say(done);
      reason = why = reasonCode = '';
      document.querySelector<HTMLElement>('main h1')?.focus();
    } catch (e) {
      error = explain(e);
      // 그사이 바뀌었으면 새로 읽어 보여준다
      await load().catch(() => {});
    } finally {
      busy = false;
    }
  }
  const submitter = (e: SubmitEvent) => (e.submitter as HTMLButtonElement).value;
  // required는 공백만 적은 사유를 통과시킨다
  const notBlank = (e: Event & { currentTarget: HTMLTextAreaElement }) => e.currentTarget.setCustomValidity(e.currentTarget.value.trim() ? '' : '사유를 적어 주세요.');
  const actions = { confirmed: '확정', rejected: '불인정', undone: '해제' };
</script>

<a href="#list" class="back"><Icon svg={arrowLeft} />평가 목록</a>
<h1 class="m-0" tabindex="-1" {@attach startHere}>평가 검토{detail ? `: ${detail.inspectedAt?.slice(0, 10) ?? ''} ${detail.ownerName ?? ''}` : ''}</h1>
<Problem text={error} />

{#if detail && shown}
  <p class="m-0">{[detail.trainType, detail.trainNumber].filter(Boolean).join(' ')} · {detail.from} → {detail.to} · 최초 도착 {when(detail.firstReceivedAt)} · 상태 <strong>{statusNames[detail.status]}{deadlineFlags(detail)}</strong></p>
  <div class="grid items-start gap-8 lg:grid-cols-[3fr_2fr]">
    <section class="rule" aria-labelledby="original">
      <h2 id="original" class="mt-0">평가자 원본 <span class="text-sm font-normal">(수정할 수 없음)</span></h2>
      <p class="m-0 text-muted-foreground">{when(shown.receivedAt)}에 도착한 제출본{detail.submissions.length > 1 ? ` · 모두 ${detail.submissions.length}번 제출` : ''}</p>
      {#each stages as stage (stage.id)}
        <h3 class="mt-6">{stage.name}</h3>
        <dl class="m-0">
          {#each stage.rows as row (row.key)}
            <div class="flex flex-wrap justify-between gap-2 border-b border-[var(--silver)] py-1"><dt>{row.label}</dt><dd class="m-0 font-bold whitespace-pre-wrap">{row.text}</dd></div>
          {/each}
        </dl>
      {/each}
      {#if photos.length}
        <h3 class="mt-6">사진</h3>
        <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0" role="list">
          {#each photos as p (p.id)}
            <li>
              {#if p.type === 'image/heic' || p.type === 'image/heif'}
                <a href={p.src} download>{p.label} 파일 받기</a>
              {:else}
                <a href={p.src} download><img src={p.src} alt={p.label} class="h-auto w-full" loading="lazy" /><span class="visually-hidden"> 파일 받기</span></a>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <div class="flex flex-col gap-4">
      <section class="rule flex flex-col gap-3" aria-labelledby="judge">
        <h2 id="judge" class="m-0">판정</h2>
        {#if detail.status === 'submitted'}
          <Button size="lg" aria-disabled={busy} onclick={() => confirmDialog?.show()}><Icon svg={checkIcon} />확정</Button>
          <Button size="lg" variant="destructive" aria-disabled={busy} onclick={() => rejectDialog?.show()}><Icon svg={xIcon} />불인정</Button>
        {:else}
          <p class="m-0">{statusNames[detail.status]} 처리되어 평가자는 수정할 수 없습니다.{operator ? '' : ' 해제는 운영자만 할 수 있습니다.'}</p>
          {#if operator}
            <span class="op-tag">운영자 전용</span>
            <Button size="lg" variant="outline" aria-disabled={busy} onclick={() => undoDialog?.show()}>{statusNames[detail.status]} 해제</Button>
          {/if}
        {/if}
      </section>

      <form class="rule flex flex-col gap-3" aria-label="기수 지정" onsubmit={(e) => { e.preventDefault(); if (chosen && chosen !== detail!.cohortId) act('PUT', 'cohort', { cohortId: chosen }, '기수를 정했습니다.'); }}>
        <h2 class="m-0">기수</h2>
        <p class="m-0">지금: <strong>{detail.cohortId ? (cohort?.name ?? '?') : '미지정'}</strong></p>
        {#if !movable}
          <p class="m-0 text-muted-foreground">이미 정한 기수를 옮기는 것은 운영자만 할 수 있습니다.</p>
        {:else if choices.length}
          <div class="field"><label for="d-cohort">기수 지정 (평가자가 속한 기수)</label>
            <NativeSelect id="d-cohort" value={chosen} onchange={(e) => (chosen = e.currentTarget.value)}>
              <option value="" disabled>골라 주세요</option>
              {#each choices as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
            </NativeSelect></div>
          <Button type="submit" variant="outline" class="self-start" aria-disabled={busy || !chosen || chosen === detail.cohortId}>지정</Button>
        {:else}
          <p class="m-0 text-muted-foreground">평가자가 속한 기수가 없습니다. 기수 화면에서 구성원으로 넣으면 정할 수 있습니다.</p>
        {/if}
      </form>

      <section class="rule" aria-labelledby="history">
        <h2 id="history" class="m-0">판정 기록</h2>
        <ol class="m-0 list-none p-0" role="list">
          {#each detail.history as h, i (i)}
            <li class="border-b border-[var(--silver)] py-3">
              <strong>{actions[h.action]}</strong> · {names.get(h.actor) ?? '알 수 없음'} · {when(h.at)}
              {#if h.reasonCode || h.reason}<br /><span class="whitespace-pre-wrap">{h.reasonCode ? `${reasonNames[h.reasonCode]}: ` : ''}{h.reason}</span>{/if}
            </li>
          {:else}
            <li class="py-3">아직 없습니다.</li>
          {/each}
        </ol>
      </section>
    </div>
  </div>

  <Dialog bind:this={confirmDialog} title="이 평가를 확정할까요?">
    <p>확정하면 평가자는 수정하거나 삭제할 수 없습니다.</p>
    <form method="dialog" class="actions" onsubmit={(e) => submitter(e) === 'ok' && act('POST', 'confirm', { submissionId: detail!.submissionId }, '확정했습니다.')}>
      <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
      <Button type="submit" value="ok">확정</Button>
    </form>
  </Dialog>

  <Dialog bind:this={rejectDialog} title="불인정 처리">
    <form method="dialog" class="field" onsubmit={(e) => submitter(e) === 'ok' && act('POST', 'reject', { submissionId: detail!.submissionId, reasonCode, reason: reason.trim() }, '불인정 처리했습니다.')}>
      <label for="d-code">사유 구분 (필수)</label>
      <NativeSelect id="d-code" required autofocus value={reasonCode} onchange={(e) => (reasonCode = e.currentTarget.value)}>
        <option value="">골라 주세요</option>
        {#each Object.entries(reasonNames) as [value, label] (value)}<option {value}>{label}</option>{/each}
      </NativeSelect>
      <label for="d-reason">사유 (필수, 평가자에게 보입니다)</label>
      <Textarea id="d-reason" rows={3} required maxlength={2000} value={reason} oninput={(e) => ((reason = e.currentTarget.value), notBlank(e))} />
      <div class="actions">
        <Button type="submit" value="cancel" variant="outline" formnovalidate>취소</Button>
        <Button type="submit" value="ok" variant="destructive">불인정</Button>
      </div>
    </form>
  </Dialog>

  <Dialog bind:this={undoDialog} title="{statusNames[detail.status]} 해제">
    <p>다시 제출 상태가 되고 해제 기록이 남습니다.</p>
    <form method="dialog" class="field" onsubmit={(e) => submitter(e) === 'ok' && act('POST', 'undo', { submissionId: detail!.submissionId, reason: why.trim() }, '해제했습니다. 다시 검토할 수 있습니다.')}>
      <label for="d-why">해제 사유 (필수)</label>
      <Textarea id="d-why" rows={3} required autofocus maxlength={2000} value={why} oninput={(e) => ((why = e.currentTarget.value), notBlank(e))} />
      <div class="actions">
        <Button type="submit" value="cancel" variant="outline" formnovalidate>취소</Button>
        <Button type="submit" value="ok">해제</Button>
      </div>
    </form>
  </Dialog>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}
