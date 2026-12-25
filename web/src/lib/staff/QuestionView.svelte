<script lang="ts">
  // 평가자에게 보이는 모양. 편집기의 닫힌 카드와 휴대폰 미리보기가 함께 쓴다. 저장하지 않는다.
  import Field from '../questions/Field.svelte';
  import RatingQuestion from '../questions/RatingQuestion.svelte';
  import type { Question, Rating } from '../survey/schema';
  import RequiredMark from '../questions/RequiredMark.svelte';

  let { q, prefix }: { q: Question; prefix: string } = $props();
  let values = $state<Record<string, unknown>>({});
  const id = $derived(`${prefix}-${q.id}`);
  const named = $derived({ ...q, label: q.label.trim() || (q.type === 'info' ? '' : '제목 없는 질문') });
</script>

{#if q.type === 'group'}
  <div class="flex flex-col gap-5">
    <h3 class="m-0">{named.label}</h3>
    {#if q.hint}<p class="m-0 text-sm text-muted-foreground">{q.hint}</p>{/if}
    {#each q.items ?? [] as item, i (item)}
      <RatingQuestion id="{id}-{i}" label={item.label.trim() || `항목 ${i + 1}`} required={q.required} value={values[i] as Rating | undefined} onchange={(v) => (values[i] = v)} />
    {/each}
  </div>
{:else if q.type === 'photo'}
  <p class="m-0 text-lg font-semibold">{named.label}<RequiredMark required={q.required} /></p>
  {#if q.hint}<p class="m-0 text-sm text-muted-foreground">{q.hint}</p>{/if}
  <p class="m-0 text-muted-foreground">사진 고르기 (최대 5장)</p>
{:else if q.type === 'info' && !q.label.trim() && !q.text?.trim()}
  <p class="m-0 text-muted-foreground">내용 없는 텍스트 블록</p>
{:else}
  <Field {id} q={named} value={values[q.id]} onchange={(v) => (values[q.id] = v)} />
{/if}
