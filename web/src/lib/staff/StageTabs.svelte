<script lang="ts">
  // tabs 지침: 한 줄 가로 스크롤, 화살표 키로 옮기면 바로 고른다. focusgroup은 지원이 적어 tabindex로 한다.
  import { tick } from 'svelte';
  import type { Stage } from '../survey/schema';

  let { stages, active, onselect, prefix, label = '평가 단계' }: { stages: Stage[]; active: string; onselect: (id: string) => void; prefix: string; label?: string } = $props();

  async function key(event: KeyboardEvent, i: number) {
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: stages.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = stages[(to + stages.length) % stages.length];
    onselect(next.id);
    await tick();
    document.getElementById(`${prefix}-tab-${next.id}`)?.focus();
  }
  $effect(() => {
    document.getElementById(`${prefix}-tab-${active}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
</script>

<div class="tablist" role="tablist" aria-label={label}>
  {#each stages as stage, i (stage.id)}
    <button type="button" role="tab" id="{prefix}-tab-{stage.id}" aria-selected={stage.id === active} tabindex={stage.id === active ? 0 : -1}
      onclick={() => onselect(stage.id)} onkeydown={(e) => key(e, i)}>{stage.name.trim() || `탭 ${i + 1}`}</button>
  {/each}
</div>
