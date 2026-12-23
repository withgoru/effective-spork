<script lang="ts">
  // 평가 하나를 그린다. 평가가 바뀌면 부모가 {#key}로 새로 만들어야 한다(입력칸을 재사용하면 안 된다).
  import { liveQuery } from 'dexie';
  import { onMount, untrack } from 'svelte';
  import { Button } from '../ui/button';
  import RatingQuestion from '../questions/RatingQuestion.svelte';
  import LongQuestion from '../questions/LongQuestion.svelte';
  import ShortQuestion from '../questions/ShortQuestion.svelte';
  import TicketQuestion from '../questions/TicketQuestion.svelte';
  import PhotoQuestion from '../questions/PhotoQuestion.svelte';
  import { slot, stageFor, type Rating, type Survey } from '../survey/schema';
  import { expandStages, stopList } from '../survey/stages';
  import type { Ticket } from '../survey/ticket';
  import { addPhoto, getPhotoBlob, listPhotos, removePhoto, saveAnswer, type Photo } from '../storage/db';
  import { save } from './writes';

  type Props = { evaluationId: string; survey: Survey; answers: Record<string, unknown>; photos: Photo[]; onhome: () => void };
  let props: Props = $props();
  // 처음 값을 고정한다. 화면을 벗어난 뒤에 끝나는 사진 저장도 이 평가에 남아야 한다.
  const { evaluationId, survey } = untrack(() => props);
  let values = $state(untrack(() => ({ ...props.answers })));
  let photos = $state.raw(untrack(() => props.photos));
  let photoError = $state('');
  let adding = $state(0);
  // 구간 조건에 따라 숨기는 것(visibleStages)은 아직 하지 않고 모두 보여준다
  const stages = $derived(expandStages(survey, stopList(values)));

  onMount(() => {
    const subscription = liveQuery(() => listPhotos(evaluationId)).subscribe({
      next: (list) => ((photos = list), (photoError = '')),
      error: (e) => (photoError = String(e))
    });
    return () => subscription.unsubscribe();
  });

  function change(stageId: string, questionId: string, value: unknown) {
    values[slot(stageId, questionId)] = value;
    // 입력마다 바로 쓴다. 지연 저장이나 앱 종료 이벤트에 기대지 않는다.
    save(() => saveAnswer(evaluationId, stageId, questionId, value), value);
  }
  async function add(stageId: string, questionId: string, file: File) {
    adding++;
    try {
      // track은 실패해도 던지지 않으므로, 사진 부품이 알 수 있게 여기서 던진다
      if (!(await save(() => addPhoto(evaluationId, stageId, questionId, file))).ok) throw new Error('photo not saved');
      // 목록에 새 사진이 보인 뒤에 끝낸다. 읽기 실패는 저장 실패가 아니다.
      await listPhotos(evaluationId).then((list) => (photos = list), (e) => (photoError = String(e)));
    } finally {
      adding--;
    }
  }
</script>

<Button variant="outline" class="self-start" disabled={adding > 0} onclick={props.onhome}>← 처음으로</Button>
{#if adding > 0}<p class="m-0 font-bold">사진을 저장하고 있습니다. 잠시 기다려 주세요.</p>{/if}
<h1 class="m-0" tabindex="-1">{survey.title}</h1>
<p class="m-0">시험판이라 <strong>제출되지 않습니다</strong>. <strong>가짜 내용만</strong> 입력해 주세요.</p>
{#if photoError}<p class="m-0 font-bold text-destructive" role="alert">사진 목록을 불러오지 못했습니다. ({photoError})</p>{/if}

{#each stages as stage (stage.id)}
  <h2 class="m-0">{stage.name}</h2>
  {#each stage.questions as q (q.id)}
    {const key = $derived(slot(stage.id, q.id))}
    <div id="q-{key}" class="rounded-xl" role="group" aria-label={q.label} tabindex="-1">
      {#if q.type === 'rating'}
        <RatingQuestion id={key} label={q.label} required={q.required} value={values[key] as Rating | undefined} onchange={(v) => change(stage.id, q.id, v)} />
      {:else if q.type === 'ticket'}
        <TicketQuestion id={key} value={values[key] as Ticket | undefined} onchange={(v) => change(stage.id, q.id, v)} />
      {:else if q.type === 'short'}
        <ShortQuestion id={key} label={q.label} hint={q.hint} required={q.required} value={values[key] as string | undefined} onchange={(v) => change(stage.id, q.id, v)} />
      {:else if q.type === 'long'}
        <LongQuestion id={key} label={q.label} required={q.required} value={values[key] as string | undefined} onchange={(v) => change(stage.id, q.id, v)} />
      {:else}
        <PhotoQuestion id={key} label={q.label} required={q.required} photos={photos.filter((p) => p.questionId === q.id && stageFor(survey, q.id, p.stageId) === stage.id)} load={getPhotoBlob}
          onadd={(file) => add(stage.id, q.id, file)} onremove={(id) => save(() => removePhoto(id))} />
      {/if}
    </div>
  {/each}
{/each}
