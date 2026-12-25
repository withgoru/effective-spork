<script lang="ts">
  // 답을 읽기 전용으로 보여준다. 평가자의 제출한 답과 관리자의 결과가 함께 쓴다.
  import { slot } from '../survey/schema';
  import { summarize } from '../survey/summary';
  import type { Answers, Definition } from './store';

  let { definition, answers }: { definition: Definition; answers: Answers } = $props();
  const stages = $derived(summarize(
    { id: '', version: 0, ...definition },
    Object.fromEntries(definition.stages.flatMap((s) => Object.entries(answers).map(([q, v]) => [slot(s.id, q), v]))),
    []
  ));
</script>

{#each stages as stage (stage.id)}
  <div class="rule">
    {#if stages.length > 1}<h3 class="m-0">{stage.name}</h3>{/if}
    <dl class="m-0">
      {#each stage.rows as row (row.key)}
        <dt class="mt-3 text-muted-foreground">{row.label}</dt>
        <dd class="m-0 font-bold whitespace-pre-wrap">{row.text}</dd>
      {/each}
    </dl>
  </div>
{/each}
