<script lang="ts">
  // 평가 하나를 그린다. 평가가 바뀌면 부모가 {#key}로 새로 만들어야 한다(입력칸을 재사용하면 안 된다).
  import { liveQuery } from 'dexie';
  import { onMount, tick, untrack } from 'svelte';
  import { Button } from '../ui/button';
  import Field from '../questions/Field.svelte';
  import RatingQuestion from '../questions/RatingQuestion.svelte';
  import TicketQuestion from '../questions/TicketQuestion.svelte';
  import PhotoQuestion from '../questions/PhotoQuestion.svelte';
  import StageNav from './StageNav.svelte';
  import Icon from '../ui/icon/icon.svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import arrowRight from 'iconoir/icons/regular/arrow-right.svg?raw';
  import { answerable, slot, stageFor, type Rating, type Survey } from '../survey/schema';
  import { missingItems, visibleStages } from '../survey/stages';
  import type { Ticket } from '../survey/ticket';
  import { addPhoto, getPhotoBlob, listPhotos, removePhoto, saveAnswer, type Photo } from '../storage/db';
  import { save } from './writes';
  import { compressPhoto } from '../storage/compress';
  import { canonical } from '../survey/canonical';
  import { arrived } from '../sync/state.svelte';
  import RequiredMark from '../questions/RequiredMark.svelte';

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
  /** 서버에서 받은 값으로 바뀐 문항. 손댄 입력칸은 값이 따라 바뀌지 않아 새로 그린다. */
  let renewed = $state<Record<string, number>>({});
  let adding = $state(0);
  const ticket = $derived(values[slot('ticket', 'ticket')] as Ticket | undefined);
  const stages = $derived(visibleStages(survey, ticket, values));
  // 숨은 단계를 그대로 들고 있으면, 승차권 답을 고치는 순간 화면이 그 단계로 튄다
  let current = $state(untrack(() => (stages.find((s) => s.id === props.initialStage) ?? stages[0]).id));
  const index = $derived(Math.max(0, stages.findIndex((s) => s.id === current)));
  const stage = $derived(stages[index]);
  const missing = $derived(missingItems(survey, values, photos));
  const items = $derived(
    stages.map((s) => {
      const required = answerable(s.questions).filter((q) => q.required);
      const total = required.length;
      // 선택 문항의 빠진 것(점검불가 사유)은 필수 항목 수에 넣지 않는다
      const left = missing.filter((m) => m.stageId === s.id && required.some((q) => q.id === m.questionId)).length;
      return { id: s.id, name: s.name, total, done: total - left };
    })
  );
  // 도중 하차역 제목에는 승차권의 하차역을 붙인다
  const station = $derived(stage.when === 'intermediate' && ticket?.alightedAtTerminus === false ? ticket.to?.trim() : '');
  let title = $state<HTMLHeadingElement>();

  $effect(() => {
    const news = arrived.value;
    if (news?.evaluationId !== evaluationId) return;
    untrack(() => {
      for (const { slot: key, before, after } of news.changes) {
        // 화면이 받기 전 값 그대로일 때만 바꾼다. 그사이 입력한 것은 건드리지 않는다.
        if (canonical(values[key] ?? null) !== canonical(before ?? null)) continue;
        values[key] = after;
        renewed[key] = (renewed[key] ?? 0) + 1;
      }
    });
  });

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
    // 새 평가는 첫 입력과 함께 만든다(survey를 넘긴다)
    save(() => saveAnswer(evaluationId, stageId, questionId, value, survey), value);
  }
  async function move(id: string) {
    current = id;
    await tick();
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: 'start' });
  }
  async function add(stageId: string, questionId: string, file: File) {
    adding++;
    try {
      // track은 실패해도 던지지 않으므로, 사진 부품이 알 수 있게 여기서 던진다
      // 원본을 저장하는 대로 줄인다. 저장 경고에서 '다시 저장'해도 같이 한다. 실패하면 원본이 남고 다음에 다시 한다.
      let compressed: Promise<boolean> | undefined;
      const write = () => {
        const added = addPhoto(evaluationId, stageId, questionId, file, survey);
        compressed = added.then(compressPhoto, () => false);
        return added;
      };
      if (!(await save(write)).ok) throw new Error('photo not saved');
      await compressed;
      // 목록에 새 사진이 보인 뒤에 끝낸다. 읽기 실패는 저장 실패가 아니다.
      await listPhotos(evaluationId).then((list) => (photos = list), (e) => (photoError = String(e)));
    } finally {
      adding--;
    }
  }
</script>

<Button variant="ghost" class="-ms-3 self-start" disabled={adding > 0} onclick={props.onhome}><Icon svg={arrowLeft} />처음으로</Button>
{#if adding > 0}<p class="m-0 font-bold">사진을 저장하고 있습니다. 잠시 기다려 주세요.</p>{/if}
<h1 class="m-0" tabindex="-1">{survey.title}</h1>
{#if survey.description}<p class="m-0 whitespace-pre-line">{survey.description}</p>{/if}
<p class="m-0 text-sm text-muted-foreground">{#if !__SYNC__}시험판이라 <strong>제출되지 않습니다</strong>. <strong>가짜 내용만</strong> 입력해 주세요. {/if}(선택) 표시가 없는 항목은 필수입니다.</p>
{#if photoError}<p class="m-0 font-bold text-destructive" role="alert">사진 목록을 불러오지 못했습니다. ({photoError})</p>{/if}

<!-- 사진을 저장하는 동안에는 단계를 옮기지 않는다. 사진 입력칸이 사라지면 5장 제한이 흐트러진다. -->
<StageNav {items} current={stage.id} disabled={adding > 0} onmove={move} />

<h2 bind:this={title} class="m-0 scroll-mt-4" tabindex="-1">{stage.name}{station ? `(${station})` : ''}</h2>

<!-- 단계마다 새로 만든다. 단계 사이에 입력칸을 재사용하면 안 된다. -->
{#key stage.id}
  {#each stage.questions as q (q.id)}
    {const key = $derived(slot(stage.id, q.id))}
    {#if q.type === 'group'}
      <div class="rule flex flex-col gap-5">
        <h3 class="m-0">{q.label}<RequiredMark required={q.required} /></h3>
        {#if q.hint}<p class="m-0 text-sm text-muted-foreground">{q.hint}</p>{/if}
        {#each q.items ?? [] as item (item.id)}
          {const itemKey = $derived(slot(stage.id, item.id))}
          <div id="q-{itemKey}" role="group" aria-label="{q.label} - {item.label}" tabindex="-1">
            {#key renewed[itemKey]}
              <RatingQuestion id={itemKey} label={item.label} required={q.required} value={values[itemKey] as Rating | undefined} onchange={(v) => change(stage.id, item.id, v)} />
            {/key}
          </div>
        {/each}
      </div>
    {:else}
      <div id="q-{key}" class="rule" role="group" aria-label={q.label || '안내'} tabindex="-1">
        {#key renewed[key]}
        {#if q.type === 'ticket'}
          <TicketQuestion id={key} value={values[key] as Ticket | undefined} onchange={(v) => change(stage.id, q.id, v)} />
        {:else if q.type === 'photo'}
          <PhotoQuestion id={key} label={q.label} hint={q.hint} required={q.required} photos={photos.filter((p) => p.questionId === q.id && stageFor(survey, q.id, p.stageId) === stage.id)} load={getPhotoBlob}
            onadd={(file) => add(stage.id, q.id, file)} onremove={(id) => save(() => removePhoto(id))} />
        {:else}
          <Field id={key} {q} value={values[key]} onchange={(v) => change(stage.id, q.id, v)} />
        {/if}
        {/key}
      </div>
    {/if}
  {:else}
    <p class="rule m-0">이 단계에는 문항이 없습니다.</p>
  {/each}
{/key}

<div class="rule flex flex-col gap-2">
  {#if index < stages.length - 1}
    <Button size="lg" class="h-auto py-2" disabled={adding > 0} onclick={() => move(stages[index + 1].id)}>다음: {stages[index + 1].name}<Icon svg={arrowRight} /></Button>
  {:else if props.onreview}
    <Button size="lg" data-review disabled={adding > 0} onclick={props.onreview}>검수하기<Icon svg={arrowRight} /></Button>
  {/if}
  {#if index > 0}
    <Button size="lg" variant="outline" class="h-auto py-2" disabled={adding > 0} onclick={() => move(stages[index - 1].id)}><Icon svg={arrowLeft} />이전: {stages[index - 1].name}</Button>
  {/if}
</div>
