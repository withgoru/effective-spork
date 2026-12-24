<script lang="ts">
  // 문항 하나를 유형에 맞게 그린다. 사진·승차권·평가 묶음은 부르는 쪽이 그린다. 평가 화면과 편집기가 함께 쓴다.
  import type { Question, Rating } from '../survey/schema';
  import ChoiceQuestion from './ChoiceQuestion.svelte';
  import LongQuestion from './LongQuestion.svelte';
  import RatingQuestion from './RatingQuestion.svelte';
  import ScaleQuestion from './ScaleQuestion.svelte';
  import ShortQuestion from './ShortQuestion.svelte';

  let { id, q, value, onchange }: { id: string; q: Question; value?: unknown; onchange: (v: unknown) => void } = $props();
</script>

{#if q.type === 'rating'}
  <RatingQuestion {id} label={q.label} hint={q.hint} required={q.required} value={value as Rating | undefined} {onchange} />
{:else if q.type === 'short' || q.type === 'number' || q.type === 'date' || q.type === 'time'}
  <ShortQuestion {id} type={q.type === 'short' ? 'text' : q.type} label={q.label} hint={q.hint} required={q.required} value={value as string | number | null | undefined} {onchange} />
{:else if q.type === 'long'}
  <LongQuestion {id} label={q.label} hint={q.hint} required={q.required} value={value as string | undefined} {onchange} />
{:else if q.type === 'single' || q.type === 'multi' || q.type === 'dropdown'}
  <ChoiceQuestion {id} {q} {value} {onchange} />
{:else if q.type === 'scale'}
  <ScaleQuestion {id} {q} {value} {onchange} />
{:else if q.type === 'info'}
  {#if q.label.trim()}<h3 class="m-0">{q.label}</h3>{/if}
  <p class="m-0 whitespace-pre-line">{q.text}</p>
{/if}
