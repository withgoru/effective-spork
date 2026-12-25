<script lang="ts">
  // 배포한 설문: 진행 상태, 마감, 결과, 내보내기
  import { onMount, untrack } from 'svelte';
  import downloadIcon from 'iconoir/icons/regular/download.svg?raw';
  import Summary from '../general/Summary.svelte';
  import { answerable, scale } from '../survey/schema';
  import { koreaTime } from '../talk/store';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import Icon from '../ui/icon/icon.svelte';
  import { Label } from '../ui/label';
  import { call, download, explain } from './api';
  import Dialog from './Dialog.svelte';
  import { path, statusOf, type GeneralDetail, type Results, type Tally } from './general';
  import Problem from './Problem.svelte';
  import { announcer } from './ui.svelte';

  let { detail }: { detail: GeneralDetail } = $props();
  const id = untrack(() => detail.id);
  let results = $state.raw<Results>();
  let error = $state(''), busy = $state(false), sensitive = $state(false);
  let closeDialog = $state<Dialog>();

  const survey = $derived(results ?? detail);
  const questions = $derived(detail.draft.stages.flatMap((s) => answerable(s.questions)));
  const hidden = {
    not_published: '배포하지 않은 설문입니다.',
    open: '익명 설문의 결과는 마감한 뒤에 볼 수 있습니다.',
    too_few: '응답이 5건 미만이라 익명 설문의 결과를 열지 않습니다.'
  };

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await task();
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
  const load = () => run(async () => void (results = await call<Results>('GET', `${path(id)}/results`)));
  onMount(() => void load());
  const close = () => run(async () => {
    await call('POST', `${path(id)}/close`);
    results = await call<Results>('GET', `${path(id)}/results`);
    announcer.say('마감했습니다.');
  });
  const exportFile = () => run(async () => {
    await download(`${path(id)}/export?includeSensitive=${sensitive}`, 'survey.xlsx');
    announcer.say('엑셀 파일을 받았습니다.');
  });

  /** 건수를 화면 글자의 줄로. 선택지는 편집한 순서 */
  function counts(t: Tally): [string, number][] {
    const q = questions.find((x) => x.id === t.questionId);
    if (q?.options) return q.options.map((o) => [o.label, t.counts[o.id] ?? 0]);
    if (t.type === 'rating') return [...scale.map((name, i): [string, number] => [name, t.counts[i + 1] ?? 0]), ['점검불가', t.counts.notApplicable ?? 0]];
    return Object.entries(t.counts).sort((a, b) => Number(a[0]) - Number(b[0]));
  }
  const textTitle = (t: Tally) => (t.type === 'rating' ? '점검하지 못한 이유' : t.type === 'single' || t.type === 'multi' || t.type === 'dropdown' ? '기타에 쓴 글' : '답');
</script>

<Problem text={error} />
<p class="m-0"><strong>{statusOf(survey)}</strong> · {survey.anonymous ? '익명(관리자에게 이름이 표시되지 않습니다)' : '기명'} · 응답 {survey.responses} · 대상 {survey.invited}명</p>
<p class="m-0 text-muted-foreground">{survey.opensAt ? koreaTime(survey.opensAt) : ''}부터 {survey.closesAt ? `${koreaTime(survey.closesAt)}까지` : '직접 마감할 때까지'} (한국 시간). 배포한 설문은 고칠 수 없습니다.</p>
<div class="flex flex-wrap gap-2">
  <Button variant="outline" aria-disabled={busy} onclick={load}>새로 받기</Button>
  {#if !survey.closed}<Button variant="destructive" aria-disabled={busy} onclick={() => closeDialog?.show()}>지금 마감</Button>{/if}
</div>

{#if results?.hidden}
  <p class="rule m-0 font-bold">{hidden[results.hidden]}</p>
{:else if results}
  <section class="rule flex flex-col gap-3" aria-labelledby="g-export">
    <h2 id="g-export" class="m-0">내보내기</h2>
    <div class="check-row"><Checkbox id="g-sensitive" bind:checked={sensitive} /><Label for="g-sensitive">민감 정보로 표시한 문항 포함</Label></div>
    <Button variant="outline" class="self-start" aria-disabled={busy} onclick={exportFile}><Icon svg={downloadIcon} />엑셀 파일 받기</Button>
  </section>

  <h2 class="m-0">문항별 결과</h2>
  {#each results.questions ?? [] as t (t.questionId)}
    <section class="rule flex flex-col gap-2" aria-labelledby="t-{t.questionId}">
      <h3 id="t-{t.questionId}" class="m-0">{t.label}</h3>
      <p class="m-0 text-sm text-muted-foreground">답 {t.answered}건</p>
      {#if Object.keys(t.counts).length}
        <dl class="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
          {#each counts(t) as [name, n], i (i)}
            <dt class="border-b border-[var(--silver)] py-1">{name}</dt>
            <dd class="m-0 border-b border-[var(--silver)] py-1 text-end font-bold">{n}건</dd>
          {/each}
        </dl>
      {/if}
      {#if t.values.length}
        <details>
          <summary>{textTitle(t)} {t.values.length}개</summary>
          <ul class="m-0 ps-5">
            {#each t.values as value, i (i)}<li class="whitespace-pre-wrap">{value}</li>{/each}
          </ul>
        </details>
      {/if}
    </section>
  {/each}

  {#if results.responders}
    <h2 class="m-0">사람별 답</h2>
    {#each results.responders as r (r.userId)}
      <details class="rule">
        <summary>{r.name} · {koreaTime(r.submittedAt)}</summary>
        <Summary definition={detail.draft} answers={r.answers} />
      </details>
    {:else}
      <p class="m-0">아직 응답이 없습니다.</p>
    {/each}
  {/if}
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}

<Dialog bind:this={closeDialog} title="지금 마감할까요?">
  <p>마감한 설문은 다시 열거나 기간을 늘릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && close()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">마감하기</Button>
  </form>
</Dialog>
