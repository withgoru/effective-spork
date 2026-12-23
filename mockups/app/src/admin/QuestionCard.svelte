<script>
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import { types, hasOptions } from './surveys.svelte.js';
  let { question, index, total, readonly, open, ontoggle, onmove, oncopy, onremove } = $props();
  const id = $derived(question.uid);
  const name = $derived(question.label.trim() || '제목 없는 문항');
</script>

<li class="panel" id="card-{id}">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 class="m-0 text-base">{index + 1}. {name} <span class="font-normal text-muted-foreground">({types[question.type]}{question.required ? ', 필수' : ''})</span></h3>
    {#if !readonly}
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" id="edit-{id}" aria-expanded={open} aria-controls="body-{id}" onclick={ontoggle}>{open ? '접기' : '편집'}<span class="visually-hidden"> {name}</span></Button>
        <Button variant="outline" id="up-{id}" disabled={index === 0} onclick={() => onmove(-1)}>위로<span class="visually-hidden"> {name}</span></Button>
        <Button variant="outline" id="down-{id}" disabled={index === total - 1} onclick={() => onmove(1)}>아래로<span class="visually-hidden"> {name}</span></Button>
        <Button variant="outline" onclick={oncopy}>복제<span class="visually-hidden"> {name}</span></Button>
        <Button variant="destructive" onclick={onremove}>삭제<span class="visually-hidden"> {name}</span></Button>
      </div>
    {/if}
  </div>
  <div id="body-{id}" class="mt-3 flex flex-col gap-3" hidden={!open || readonly}>
    <div class="field"><label for="label-{id}">문항 제목 (필수)</label><Input id="label-{id}" required bind:value={question.label} autocomplete="off" /></div>
    <div class="field"><label for="type-{id}">문항 유형</label>
      <select class="control" id="type-{id}" bind:value={question.type}>{#each Object.entries(types) as [v, label]}<option value={v}>{label}</option>{/each}</select></div>
    {#if hasOptions(question.type)}
      <div class="field"><label for="opt-{id}">{question.type === 'rating' ? '평가 항목' : '선택지'} (한 줄에 하나)</label>
        {#if question.type === 'rating'}<p id="hint-{id}" class="m-0 text-muted-foreground">척도는 매우미흡~매우우수 5단계이며, 점검불가(사유 필수)가 붙습니다.</p>{/if}
        <Textarea id="opt-{id}" rows={5} bind:value={question.options} aria-describedby={question.type === 'rating' ? `hint-${id}` : undefined} /></div>
    {/if}
    {#if question.type !== 'info'}<label class="choice"><input type="checkbox" bind:checked={question.required} />필수 문항</label>{/if}
  </div>
</li>
