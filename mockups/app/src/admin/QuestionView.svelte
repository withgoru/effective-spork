<script>
  // 평가자에게 보이는 최종 모양. 편집기의 카드와 휴대폰 미리보기가 함께 쓴다.
  import RatingField from '$lib/components/app/RatingField.svelte';
  let { question, prefix } = $props();
  const id = $derived(`${prefix}-${question.uid}`);
  const title = $derived(question.title.trim() || '제목 없는 질문');
  const steps = $derived(Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i));
  const inputTypes = { short: 'text', number: 'text', date: 'date', time: 'time', photo: 'file' };
</script>

{#snippet mark()}{#if question.required}<span class="text-sm font-normal text-muted-foreground"> (필수)</span>{/if}{/snippet}

{#if question.type === 'info'}
  {#if question.title.trim()}<h3 class="m-0 text-lg">{question.title}</h3>{/if}
  <p class="m-0 whitespace-pre-line">{question.description.trim() || (question.title.trim() ? '' : '내용 없는 텍스트 블록')}</p>
{:else if question.type === 'rating'}
  <div class="bare"><RatingField {id} label={title} required={question.required} /></div>
{:else if question.type === 'group'}
  <h3 class="m-0 mb-3 text-lg">{title}</h3>
  <div class="flex flex-col gap-3">
    {#each question.items as item, i}
      <RatingField id="{id}-{i}" label={item.trim() || `항목 ${i + 1}`} required={question.required} />
    {/each}
  </div>
{:else if ['single', 'multi', 'scale'].includes(question.type)}
  <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
    <legend class="mb-2 p-0 font-bold">{title}{@render mark()}</legend>
    {#if question.type === 'scale'}
      <div class="flex flex-wrap items-center gap-2">
        {#if question.minLabel}<span>{question.minLabel}</span>{/if}
        {#each steps as n}<label class="choice"><input type="radio" name={id} />{n}</label>{/each}
        {#if question.maxLabel}<span>{question.maxLabel}</span>{/if}
      </div>
    {:else}
      {#each question.options as o}<label class="choice"><input type={question.type === 'multi' ? 'checkbox' : 'radio'} name={id} />{o}</label>{/each}
      {#if question.other}
        <div class="flex items-center gap-2"><label class="choice"><input type={question.type === 'multi' ? 'checkbox' : 'radio'} name={id} />기타</label><input class="control" aria-label="{title} 기타 내용" /></div>
      {/if}
    {/if}
  </fieldset>
{:else}
  <div class="field">
    <label for={id} class="font-bold">{title}{@render mark()}</label>
    {#if question.type === 'long'}<textarea class="control" {id} rows="3"></textarea>
    {:else if question.type === 'dropdown'}<select class="control" {id}><option value="">선택</option>{#each question.options as o}<option>{o}</option>{/each}</select>
    {:else}<input class="control" {id} type={inputTypes[question.type]} accept={question.type === 'photo' ? 'image/*' : undefined} multiple={question.type === 'photo'} inputmode={question.type === 'number' ? 'numeric' : undefined} />{/if}
  </div>
{/if}
