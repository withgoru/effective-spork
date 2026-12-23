<script lang="ts">
  // 검수 화면. 친 글이 아니라 저장소에 남은 값을 읽어 보여준다.
  import { liveQuery } from 'dexie';
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import Review from './Review.svelte';
  import Icon from '../ui/icon/icon.svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import { slot, type Survey } from '../survey/schema';
  import { missingItems } from '../survey/stages';
  import { listPhotos, loadAnswers, type Photo } from '../storage/db';
  import { status } from '../storage/status.svelte';
  import { parseKey } from './writes';

  type Props = { evaluationId: string; survey: Survey; onfix: (stageId: string, questionId: string) => void; onback: () => void };
  let { evaluationId, survey, onfix, onback }: Props = $props();

  // 서버가 없는 빌드에는 제출이 아예 들어가지 않는다
  const submit = __SYNC__ ? import('../sync/SubmitPanel.svelte') : undefined;

  let stored = $state.raw<{ answers: Record<string, unknown>; photos: Photo[] }>();
  let error = $state('');
  const failed = $derived(
    new Set(
      Object.keys(status.failures)
        .map(parseKey)
        .flatMap((t) => (t.kind !== 'other' && t.evaluationId === evaluationId ? [slot(t.stageId, t.questionId)] : []))
    )
  );

  onMount(() => {
    const subscription = liveQuery(() => Promise.all([loadAnswers(evaluationId), listPhotos(evaluationId)])).subscribe({
      next: ([rows, photos]) => {
        stored = { answers: Object.fromEntries(rows.map((a) => [slot(a.stageId, a.questionId), a.value])), photos };
        error = '';
      },
      error: (e) => (error = String(e))
    });
    return () => subscription.unsubscribe();
  });
</script>

<Button variant="ghost" class="-ms-3 self-start" onclick={onback}><Icon svg={arrowLeft} />입력 화면으로</Button>
<h1 class="m-0">{survey.title}</h1>
{#if error}<p class="m-0 font-bold text-destructive" role="alert">저장한 내용을 불러오지 못했습니다. ({error})</p>{/if}
{#if stored}
  <Review sends={__SYNC__} {survey} answers={stored.answers} photos={stored.photos} {onfix} {failed} unsaved={status.error ? 'failed' : status.pending ? 'pending' : undefined} />
  {#if __SYNC__}
    {#await submit then module}
      {#if module}
        <module.default {evaluationId} {survey} complete={!missingItems(survey, stored.answers, stored.photos).length} unsaved={!!(status.error || status.pending)} />
      {/if}
    {/await}
  {/if}
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}
