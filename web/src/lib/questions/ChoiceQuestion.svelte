<script lang="ts">
  // 객관식·체크박스·드롭다운. 값은 { selected: 선택지 ID, other: 직접 입력 | null }
  import { untrack } from 'svelte';
  import type { Question } from '../survey/schema';
  import { choiceOf, type Choice } from '../survey/values';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  import { NativeSelect } from '../ui/native-select';
  import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
  import { savedText } from './text';

  let { id, q, value, onchange }: { id: string; q: Question; value?: unknown; onchange: (v: Choice) => void } = $props();
  const OTHER = '__other__'; // 선택지 ID는 밑줄로 시작할 수 없다
  const v = $derived(choiceOf(value));
  const single = $derived(v.other !== null ? OTHER : (v.selected[0] ?? ''));
  const options = $derived(q.options ?? []);
  // '기타'를 잠시 끄거나 다른 것을 골라도 친 글은 남긴다
  let typed = $state(untrack(() => choiceOf(value).other ?? ''));

  const pick = (next: string) => onchange(next === OTHER ? { selected: [], other: typed } : { selected: next ? [next] : [], other: null });
  const toggle = (option: string, on: boolean) =>
    onchange({ selected: options.map((o) => o.id).filter((x) => (x === option ? on : v.selected.includes(x))), other: v.other });
  const write = (text: string) => ((typed = text), onchange({ selected: q.type === 'multi' ? v.selected : [], other: text }));
</script>

{#snippet mark()}{#if q.required}<span class="visually-hidden"> (필수)</span>{:else}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}{/snippet}
{#snippet hint()}{#if q.hint}<p class="m-0 text-sm text-muted-foreground" id="{id}-hint">{q.hint}</p>{/if}{/snippet}
{#snippet other()}
  {#if v.other !== null}
    <Input id="{id}-other-text" type="text" autocomplete="off" aria-label="{q.label} 기타 내용" aria-describedby="{id}-other-note" {@attach savedText(typed)} oninput={(e) => write(e.currentTarget.value)} />
    <p class="m-0 text-sm text-muted-foreground empty:sr-only" id="{id}-other-note">{v.other.trim() ? '' : "'기타' 내용을 적어야 제출할 수 있습니다."}</p>
  {/if}
{/snippet}

{#if q.type === 'dropdown'}
  <div class="flex flex-col gap-2">
    <Label for={id} class="block text-lg font-semibold">{q.label}{@render mark()}</Label>
    {@render hint()}
    <NativeSelect {id} required={q.required} value={single} aria-describedby={q.hint ? `${id}-hint` : undefined} onchange={(e) => pick(e.currentTarget.value)}>
      <option value="">골라 주세요</option>
      {#each options as o (o.id)}<option value={o.id}>{o.label}</option>{/each}
      {#if q.other}<option value={OTHER}>기타(직접 입력)</option>{/if}
    </NativeSelect>
    {@render other()}
  </div>
{:else}
  <fieldset class="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" aria-describedby={q.hint ? `${id}-hint` : undefined}>
    <legend class="mb-1 p-0 text-lg font-semibold" id="{id}-legend">{q.label}{@render mark()}</legend>
    {@render hint()}
    {#if q.type === 'single'}
      <RadioGroup required={q.required} aria-labelledby="{id}-legend" value={single} onValueChange={pick}>
        {#each options as o (o.id)}
          <div class="check-row"><RadioGroupItem id="{id}-{o.id}" value={o.id} /><Label for="{id}-{o.id}">{o.label}</Label></div>
        {/each}
        {#if q.other}<div class="check-row"><RadioGroupItem id="{id}-other" value={OTHER} /><Label for="{id}-other">기타</Label></div>{/if}
      </RadioGroup>
      {@render other()}
      {#if !q.required && single}<Button variant="ghost" class="self-start" onclick={() => pick('')}>선택 지우기<span class="visually-hidden">: {q.label}</span></Button>{/if}
    {:else}
      {#each options as o (o.id)}
        <div class="check-row"><Checkbox id="{id}-{o.id}" checked={v.selected.includes(o.id)} onCheckedChange={(on) => toggle(o.id, on)} /><Label for="{id}-{o.id}">{o.label}</Label></div>
      {/each}
      {#if q.other}
        <div class="check-row"><Checkbox id="{id}-other" checked={v.other !== null} onCheckedChange={(on) => onchange({ selected: v.selected, other: on ? typed : null })} /><Label for="{id}-other">기타</Label></div>
        {@render other()}
      {/if}
    {/if}
  </fieldset>
{/if}
