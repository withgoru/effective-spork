<script>
  // 평가자 화면과 같은 컴포넌트로 보여준다
  import RatingField from '$lib/components/app/RatingField.svelte';
  import { hasOptions } from './surveys.svelte.js';
  let { sections } = $props();
  const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
</script>

{#each sections as section}
  {#if section.questions.length}
    <h2 class="text-lg">{section.name}</h2>
    <div class="flex flex-col gap-3">
      {#each section.questions as question (question.uid)}
        {@const mark = question.required ? ' (필수)' : ''}
        {#if question.type === 'info'}
          <p class="m-0">{question.label}</p>
        {:else if question.type === 'rating'}
          <h3 class="m-0 text-base">{question.label}</h3>
          {#each lines(question.options) as item, i}<RatingField id="pv-{question.uid}-{i}" label={item} />{/each}
        {:else if hasOptions(question.type)}
          <fieldset class="panel m-0 flex flex-col gap-2">
            <legend class="font-bold">{question.label}{mark}</legend>
            {#each lines(question.options) as o}<label class="choice"><input type={question.type === 'multi' ? 'checkbox' : 'radio'} name="pv-{question.uid}" />{o}</label>{/each}
          </fieldset>
        {:else}
          <div class="field panel">
            <label for="pv-{question.uid}" class="font-bold">{question.label}{mark}</label>
            {#if question.type === 'long'}<textarea class="control" id="pv-{question.uid}" rows="3"></textarea>
            {:else}<input class="control" id="pv-{question.uid}" type={question.type === 'datetime' ? 'datetime-local' : question.type === 'photo' ? 'file' : 'text'} accept={question.type === 'photo' ? 'image/*' : undefined} multiple={question.type === 'photo'} inputmode={question.type === 'number' ? 'numeric' : undefined} />{/if}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
{/each}
