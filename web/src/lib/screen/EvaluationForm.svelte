<script lang="ts">
  // 평가 하나를 그린다. 평가가 바뀌면 부모가 {#key}로 새로 만들어야 한다(입력칸을 재사용하면 안 된다).
  import { liveQuery } from 'dexie';
  import { onMount, tick, untrack } from 'svelte';
  import { Button } from '../ui/button';
  import RatingQuestion from '../questions/RatingQuestion.svelte';
  import LongQuestion from '../questions/LongQuestion.svelte';
  import ShortQuestion from '../questions/ShortQuestion.svelte';
  import TicketQuestion from '../questions/TicketQuestion.svelte';
  import PhotoQuestion from '../questions/PhotoQuestion.svelte';
  import StageNav from './StageNav.svelte';
  import StopControls from './StopControls.svelte';
  import { slot, stageFor, stageOf, type Rating, type Survey } from '../survey/schema';
  import { addStop, missingItems, removeStop, STOPS, stopList, visibleStages } from '../survey/stages';
  import type { Ticket } from '../survey/ticket';
  import { addPhoto, getPhotoBlob, listPhotos, removePhoto, saveAnswer, type Photo } from '../storage/db';
  import { save } from './writes';

  type Props = {
    evaluationId: string;
    survey: Survey;
    answers: Record<string, unknown>;
    photos: Photo[];
    /** 처음에 보여줄 단계. 없거나 지금 보이지 않는 단계면 첫 단계 */
    initialStage?: string;
    onhome: () => void;
    /** 넘기면 마지막 단계에 '검수하기' 버튼이 생긴다 */
    onreview?: () => void;
  };
  let props: Props = $props();
  // 처음 값을 고정한다. 화면을 벗어난 뒤에 끝나는 사진 저장도 이 평가에 남아야 한다.
  const { evaluationId, survey } = untrack(() => props);
  let values = $state(untrack(() => ({ ...props.answers })));
  let photos = $state.raw(untrack(() => props.photos));
  let photoError = $state('');
  let adding = $state(0);
  const ticket = $derived(values[slot('ticket', 'ticket')] as Ticket | undefined);
  const stages = $derived(visibleStages(survey, ticket, stopList(values)));
  // 숨은 단계를 그대로 들고 있으면, 승차권 답을 고치는 순간 화면이 그 단계로 튄다
  let current = $state(untrack(() => (stages.find((s) => s.id === props.initialStage) ?? stages[0]).id));
  const index = $derived(Math.max(0, stages.findIndex((s) => s.id === current)));
  const stage = $derived(stages[index]);
  const missing = $derived(missingItems(survey, values, photos));
  const items = $derived(
    stages.map((s) => {
      const total = s.questions.filter((q) => q.required).length;
      // 선택 문항의 빠진 것(점검불가 사유)은 필수 항목 수에 넣지 않는다
      const left = missing.filter((m) => m.stageId === s.id && s.questions.some((q) => q.id === m.questionId && q.required)).length;
      return { id: s.id, name: s.name, total, done: total - left };
    })
  );
  const stops = $derived(stages.filter((s) => s.repeatable));
  const repeatable = $derived(survey.stages.some((s) => s.repeatable));
  let title = $state<HTMLHeadingElement>();

  onMount(() => {
    const subscription = liveQuery(() => listPhotos(evaluationId)).subscribe({
      next: (list) => ((photos = list), (photoError = '')),
      error: (e) => (photoError = String(e))
    });
    return () => subscription.unsubscribe();
  });

  function change(stageId: string, questionId: string, value: unknown, at?: { stageId: string; questionId: string }) {
    values[slot(stageId, questionId)] = value;
    // 입력마다 바로 쓴다. 지연 저장이나 앱 종료 이벤트에 기대지 않는다.
    save(() => saveAnswer(evaluationId, stageId, questionId, value, at), value);
  }
  async function move(id: string) {
    current = id;
    await tick();
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: 'start' });
  }
  /** 정차역 목록을 저장하고 그 정차역으로 간다. 이어서 작성할 때도 그곳이 열린다. */
  function saveStops(ids: string[], next: string) {
    const questionId = (stageOf(survey, next) ?? stage).questions[0].id;
    change(STOPS.stageId, STOPS.questionId, ids, { stageId: next, questionId });
    move(next);
  }
  function onAddStop() {
    const next = addStop(survey, ticket, stopList(values));
    saveStops(next.stops, next.id);
  }
  function onRemoveStop() {
    const at = stops.findIndex((s) => s.id === stage.id);
    const ids = removeStop(survey, ticket, stopList(values), stage.id);
    const shown = visibleStages(survey, ticket, ids).filter((s) => s.repeatable);
    // 보일 정차역이 없으면 그 앞 단계로
    saveStops(ids, shown[Math.max(0, at - 1)]?.id ?? stages[Math.max(0, index - 1)].id);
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

<!-- 사진을 저장하는 동안에는 단계를 옮기지 않는다. 사진 입력칸이 사라지면 5장 제한이 흐트러진다. -->
<StageNav {items} current={stage.id} disabled={adding > 0} onmove={move} />
{#if repeatable && !stops.length}<StopControls disabled={adding > 0} onadd={onAddStop} />{/if}

<h2 bind:this={title} class="m-0 scroll-mt-4" tabindex="-1">{stage.name}</h2>

<!-- 단계마다 새로 만든다. 같은 문항 ID의 입력칸을 정차역끼리 재사용하면 안 된다. -->
{#key stage.id}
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
  {#if stage.repeatable}
    <StopControls name={stage.name} disabled={adding > 0} onadd={onAddStop} onremove={onRemoveStop} />
  {/if}
{/key}

<div class="ticket-cut flex flex-col gap-2 pt-4">
  {#if index < stages.length - 1}
    <Button size="lg" class="h-auto py-2" disabled={adding > 0} onclick={() => move(stages[index + 1].id)}>다음: {stages[index + 1].name} →</Button>
  {:else if props.onreview}
    <Button size="lg" data-review disabled={adding > 0} onclick={props.onreview}>검수하기 →</Button>
  {/if}
  {#if index > 0}
    <Button size="lg" variant="outline" class="h-auto py-2" disabled={adding > 0} onclick={() => move(stages[index - 1].id)}>← 이전: {stages[index - 1].name}</Button>
  {/if}
</div>
