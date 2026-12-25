<script lang="ts">
  // 단계 목록. 어느 단계인지와 필수 항목을 얼마나 채웠는지 보여주고, 누른 단계를 알린다.
  import { Button } from '../ui/button';

  type Item = { id: string; name: string; done: number; total: number };
  let { items, current, disabled = false, onmove, label = '평가 단계' }: { items: Item[]; current: string; disabled?: boolean; onmove: (id: string) => void; label?: string } = $props();
</script>

<nav aria-label={label}>
  <ol class="m-0 grid list-none gap-x-1 gap-y-2 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,6.5em),1fr))]" role="list">
    {#each items as item (item.id)}
      <li class="flex">
        <Button class="stage h-auto min-h-14 w-full flex-col gap-0 px-1 py-2" variant="ghost" aria-current={item.id === current ? 'step' : undefined} {disabled} onclick={() => onmove(item.id)}>
          <span>{item.name}</span>
          {#if item.total}<span class="text-sm font-normal">{item.done}/{item.total} 완료</span>{/if}
        </Button>
      </li>
    {/each}
  </ol>
</nav>
