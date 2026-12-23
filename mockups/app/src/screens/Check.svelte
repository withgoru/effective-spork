<script>
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { app, go } from '$lib/store.svelte.js';
  import { stages } from '$lib/data.js';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import TextField from '$lib/components/app/TextField.svelte';
  import RatingField from '$lib/components/app/RatingField.svelte';
  const index = $derived(stages.findIndex((s) => s.id === app.stage));
  const stage = $derived(stages[index]);
  const count = (s) => s.items.filter((_, i) => app.answers[`${s.id}-${i}`]).length + (s.fields ?? []).filter((f) => app.fields[f.id]?.trim()).length;
  const size = (s) => s.items.length + (s.fields?.length ?? 0);
  let title;
  async function move(id) { app.stage = id; await tick(); title.focus(); }
</script>

<Heading>단계별 평가</Heading>

<nav aria-label="평가 단계">
  <ol class="m-0 grid list-none gap-x-1 gap-y-2 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,6.5em),1fr))]" role="list">
    {#each stages as s}
      <li class="flex">
        <Button class="stage h-auto min-h-14 w-full flex-col gap-0 px-1 py-2" variant="ghost" aria-current={s.id === app.stage ? 'step' : undefined} onclick={() => move(s.id)}>
          <span>{s.name}</span><span class="text-sm font-normal">{count(s)}/{size(s)} 완료</span>
        </Button>
      </li>
    {/each}
  </ol>
</nav>

<h2 bind:this={title} tabindex="-1" class="m-0">{stage.name}</h2>

<form class="flex flex-col gap-4" aria-label="{stage.name} 평가" onsubmit={(e) => e.preventDefault()}>
  {#each stage.fields ?? [] as field (field.id)}
    <TextField {field} />
  {/each}
  {#each stage.items as item, i (stage.id + i)}
    <RatingField id="{stage.id}-{i}" label={item} />
  {/each}
</form>

{#if index < stages.length - 1}
  <Button size="lg" onclick={() => move(stages[index + 1].id)}>다음: {stages[index + 1].name}<Icon name="arrow-right" /></Button>
{:else}
  <Button size="lg" onclick={() => go('review')}>검수하기<Icon name="arrow-right" /></Button>
{/if}
{#if index > 0}
  <Button size="lg" variant="outline" onclick={() => move(stages[index - 1].id)}><Icon name="arrow-left" />이전: {stages[index - 1].name}</Button>
{/if}
