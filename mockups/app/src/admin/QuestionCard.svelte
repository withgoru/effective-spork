<script>
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Label } from '$lib/components/ui/label';
  import { Switch } from '$lib/components/ui/switch';
  // 선택한 문항만 그 자리에서 편집한다
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import Icon from '$lib/components/app/Icon.svelte';
  import RatingField from '$lib/components/app/RatingField.svelte';
  import { types, hasOptions } from './surveys.svelte.js';
  let { question, index, total, onmove, oncopy, onremove, onchange } = $props();
  const id = $derived(question.uid);
  const name = $derived(question.title.trim() || (question.type === 'info' ? question.description.trim().slice(0, 20) || '텍스트 블록' : '제목 없는 질문'));
  const mark = $derived(question.type === 'multi' ? 'square' : question.type === 'single' ? 'round' : '');

  async function addOption(at) {
    question.options.splice(at, 0, `옵션 ${question.options.length + 1}`);
    onchange();
    await tick();
    document.getElementById(`o-${id}-${at}`)?.select();
  }
  async function removeOption(i) {
    question.options.splice(i, 1);
    onchange();
    await tick();
    document.getElementById(`o-${id}-${Math.max(0, i - 1)}`)?.focus();
  }
  // 평가 묶음: 슬라이더를 하나씩 쌓는다
  async function addItem() {
    question.items.push(`항목 ${question.items.length + 1}`);
    onchange();
    await tick();
    document.getElementById(`i-${id}-${question.items.length - 1}`)?.select();
  }
  async function removeItem(i) {
    question.items.splice(i, 1);
    onchange();
    await tick();
    document.getElementById(`i-${id}-${Math.max(0, i - 1)}`)?.focus();
  }
  function changeType() {
    if (question.type === 'group' && !question.items.length) question.items = ['항목 1'];
    if (hasOptions(question.type) && !question.options.length) question.options = ['옵션 1'];
  }
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-end gap-3">
    <div class="field grow basis-60">
      <label for="title-{id}" class="visually-hidden">질문</label>
      <Input class="text-lg font-bold" id="title-{id}" bind:value={question.title} placeholder={question.type === 'info' ? '제목 (선택)' : '질문'} autocomplete="off" />
    </div>
    <div class="field basis-48">
      <label for="type-{id}" class="visually-hidden">질문 유형</label>
      <NativeSelect id="type-{id}" bind:value={question.type} onchange={changeType}>{#each Object.entries(types) as [v, label]}<option value={v}>{label}</option>{/each}</NativeSelect>
    </div>
  </div>

  {#if hasOptions(question.type)}
    <ol class="m-0 flex list-none flex-col gap-2 p-0" role="list">
      {#each question.options as _, i}
        <li class="flex items-center gap-2">
          {#if mark}<span class="mark {mark}" aria-hidden="true"></span>{:else}<span aria-hidden="true">{i + 1}.</span>{/if}
          <Input class="underline-input" id="o-{id}-{i}" aria-label="옵션 {i + 1}" bind:value={question.options[i]} autocomplete="off"
            onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addOption(i + 1); } }} />
          {#if question.options.length > 1}<Button variant="ghost" size="icon" class="icon-btn" aria-label="옵션 {i + 1} 삭제" onclick={() => removeOption(i)}><Icon name="xmark" /></Button>{/if}
        </li>
      {/each}
    </ol>
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="ghost" onclick={() => addOption(question.options.length)}><Icon name="plus" />옵션 추가</Button>
      {#if question.type !== 'dropdown'}
        <div class="check-row"><Checkbox id="other-{id}" bind:checked={question.other} onCheckedChange={onchange} /><Label for="other-{id}">"기타" 직접 입력 넣기</Label></div>
      {/if}
    </div>
  {:else if question.type === 'rating'}
    <fieldset disabled class="bare no-title m-0 border-0 p-0"><RatingField id="ed-{id}" label={name} required={question.required} /></fieldset>
  {:else if question.type === 'group'}
    <ol class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each question.items as item, i}
        <li class="rule flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <Input class="underline-input font-bold" id="i-{id}-{i}" aria-label="항목 {i + 1} 이름" bind:value={question.items[i]} autocomplete="off" />
            {#if question.items.length > 1}<Button variant="ghost" size="icon" class="icon-btn" aria-label="항목 {i + 1} 삭제" onclick={() => removeItem(i)}><Icon name="xmark" /></Button>{/if}
          </div>
          <fieldset disabled class="bare no-title m-0 min-w-0 border-0 p-0"><RatingField id="ed-{id}-{i}" label={item.trim() || `항목 ${i + 1}`} required={question.required} /></fieldset>
        </li>
      {/each}
    </ol>
    <Button variant="ghost" class="self-start" onclick={addItem}><Icon name="plus" />항목 추가</Button>
  {:else if question.type === 'scale'}
    <div class="fields">
      <div class="field"><label for="min-{id}">시작</label><NativeSelect id="min-{id}" bind:value={question.min}><option value={0}>0</option><option value={1}>1</option></NativeSelect></div>
      <div class="field"><label for="max-{id}">끝</label><NativeSelect id="max-{id}" bind:value={question.max}>{#each [2, 3, 4, 5, 6, 7, 8, 9, 10] as n}<option value={n}>{n}</option>{/each}</NativeSelect></div>
      <div class="field"><label for="minl-{id}">시작 설명</label><Input id="minl-{id}" bind:value={question.minLabel} /></div>
      <div class="field"><label for="maxl-{id}">끝 설명</label><Input id="maxl-{id}" bind:value={question.maxLabel} /></div>
    </div>
  {:else if question.type === 'info'}
    <div class="field"><label for="desc-{id}">내용</label><Textarea id="desc-{id}" rows={4} bind:value={question.description} /></div>
  {:else}
    <p class="example">{types[question.type]} 답변이 들어갈 자리</p>
  {/if}

  <div class="flex flex-wrap items-center justify-end gap-1 border-t border-border pt-2">
    <Button variant="ghost" size="icon" class="icon-btn" id="up-{id}" aria-label="{name} 위로 옮기기" title="위로" disabled={index === 0} onclick={() => onmove(-1)}><Icon name="arrow-up" /></Button>
    <Button variant="ghost" size="icon" class="icon-btn" id="down-{id}" aria-label="{name} 아래로 옮기기" title="아래로" disabled={index === total - 1} onclick={() => onmove(1)}><Icon name="arrow-down" /></Button>
    <Button variant="ghost" size="icon" class="icon-btn" aria-label="{name} 복제" title="복제" onclick={oncopy}><Icon name="copy" /></Button>
    <Button variant="ghost" size="icon" class="icon-btn" aria-label="{name} 삭제" title="삭제" onclick={onremove}><Icon name="trash" /></Button>
    {#if question.type !== 'info'}
      <div class="switch-row"><Label for="required-{id}" class="text-base">필수</Label><Switch id="required-{id}" bind:checked={question.required} onCheckedChange={onchange} /></div>
    {/if}
  </div>
</div>
