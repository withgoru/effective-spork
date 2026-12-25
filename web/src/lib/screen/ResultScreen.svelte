<script lang="ts">
  // 확정·불인정된 평가. 결과와 사유를 맨 위에 두고 내용은 읽기만 한다.
  import { liveQuery } from 'dexie';
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import checkIcon from 'iconoir/icons/regular/check.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { slot, type Survey } from '../survey/schema';
  import { summarize, type StageSummary } from '../survey/summary';
  import { listPhotos, loadAnswers } from '../storage/db';
  import { reviewText } from '../sync/review';
  import { submissionOf } from '../sync/state.svelte';
  import type { Review } from '../sync/sync';
  import { unsavedAnswers } from './writes';

  type Props = { evaluationId: string; survey: Survey; review: Review; onback: () => void };
  let { evaluationId, survey, review, onback }: Props = $props();

  let stages = $state.raw<StageSummary[]>();
  let error = $state('');
  const rejected = $derived(review.status === 'rejected');
  const changed = $derived(submissionOf(evaluationId).state === 'changed');

  // 입력하던 중에 결과를 받으면 이 화면으로 바뀐다. 제목에서 시작한다.
  const start = (heading: HTMLElement) => heading.focus();

  onMount(() => {
    const subscription = liveQuery(() => Promise.all([loadAnswers(evaluationId), listPhotos(evaluationId)])).subscribe({
      next: ([rows, photos]) => {
        // 저장하지 못한 입력도 숨기지 않는다
        const answers = { ...Object.fromEntries(rows.map((a) => [slot(a.stageId, a.questionId), a.value])), ...unsavedAnswers(evaluationId) };
        stages = summarize(survey, answers, photos);
        error = '';
      },
      error: (e) => (error = String(e))
    });
    return () => subscription.unsubscribe();
  });
</script>

<Button variant="ghost" class="-ms-3 self-start" onclick={onback}><Icon svg={arrowLeft} />처음으로</Button>
<h1 class="m-0" tabindex="-1" {@attach start}>{survey.title}</h1>
<div class={rejected ? 'rule-danger' : 'rule'}>
  <p class="with-icon m-0 font-bold"><Icon svg={rejected ? warningIcon : checkIcon} />{reviewText(review)}</p>
</div>
<p class="m-0 text-muted-foreground">아래는 이 휴대폰에 저장된 내용이며 고칠 수 없습니다.{#if changed} 제출한 뒤에 고친 내용이 있고, 그 내용은 서버에 반영되지 않았습니다.{/if}</p>
{#if error}<p class="m-0 font-bold text-destructive" role="alert">저장한 내용을 불러오지 못했습니다. ({error})</p>{/if}
{#each stages ?? [] as stage (stage.id)}
  <section class="rule">
    <h2 class="m-0">{stage.name}</h2>
    <dl class="m-0">
      {#each stage.rows as row (row.key)}
        <dt class="mt-3 text-muted-foreground">{row.label}</dt>
        <dd class="m-0 font-bold whitespace-pre-wrap">{row.text}</dd>
      {/each}
    </dl>
  </section>
{/each}
