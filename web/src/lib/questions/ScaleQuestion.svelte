<script lang="ts">
  // 선형 배율: min~max 가운데 하나
  import type { Question } from '../survey/schema';
  import { Button } from '../ui/button';
  import { Label } from '../ui/label';
  import { RadioGroup, RadioGroupItem } from '../ui/radio-group';

  let { id, q, value, onchange }: { id: string; q: Question; value?: unknown; onchange: (v: number | null) => void } = $props();
  const steps = $derived(Array.from({ length: q.max! - q.min! + 1 }, (_, i) => q.min! + i));
  const picked = $derived(typeof value === 'number' ? String(value) : '');
  const ends = $derived([q.minLabel && `${q.min} ${q.minLabel}`, q.maxLabel && `${q.max} ${q.maxLabel}`].filter(Boolean).join(' · '));
</script>

<fieldset class="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" aria-describedby="{q.hint ? `${id}-hint ` : ''}{ends ? `${id}-ends` : ''}">
  <legend class="mb-1 p-0 text-lg font-semibold" id="{id}-legend">{q.label}{#if q.required}<span class="visually-hidden"> (필수)</span>{:else}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</legend>
  {#if q.hint}<p class="m-0 text-sm text-muted-foreground" id="{id}-hint">{q.hint}</p>{/if}
  {#if ends}<p class="m-0 text-sm text-muted-foreground" id="{id}-ends">{ends}</p>{/if}
  <RadioGroup class="flex flex-wrap gap-x-5" required={q.required} aria-labelledby="{id}-legend" value={picked} onValueChange={(next) => onchange(next === '' ? null : Number(next))}>
    {#each steps as n (n)}
      <div class="check-row min-w-12"><RadioGroupItem id="{id}-{n}" value={String(n)} /><Label for="{id}-{n}">{n}</Label></div>
    {/each}
  </RadioGroup>
  {#if !q.required && picked}<Button variant="ghost" class="self-start" onclick={() => onchange(null)}>선택 지우기<span class="visually-hidden">: {q.label}</span></Button>{/if}
</fieldset>
