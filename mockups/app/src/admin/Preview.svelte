<script>
  import QuestionView from './QuestionView.svelte';
  let { sections } = $props();
</script>

{#each sections as section (section.uid)}
  {#if section.questions.length}
    <h2 class="text-lg">{section.name}</h2>
    <div class="flex flex-col gap-3">
      {#each section.questions as question (question.uid)}
        <div class="panel"><QuestionView {question} prefix="pv" /></div>
      {/each}
    </div>
  {/if}
{/each}
