<script lang="ts">
  // 아직 서버에 없는 글의 상태. 거절된 글도 휴대폰에 남는다.
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { run } from '../sync/scheduler';
  import type { Outgoing } from '../storage/db';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { rejection, takeBack } from './store';

  let { item, onback }: { item: Outgoing; onback?: () => void } = $props();
</script>

{#if item.error}
  <p class="with-icon m-0 font-bold text-destructive"><Icon svg={warningIcon} />보내지 못했습니다. {rejection(item.error)}</p>
  <div class="mt-2 flex flex-wrap gap-2">
    <Button variant="outline" onclick={() => run(true)}>다시 보내기</Button>
    {#if onback || item.kind === 'remove'}<Button variant="outline" onclick={async () => { await takeBack(item.key); onback?.(); }}>{item.kind === 'remove' ? '삭제 그만두기' : '글 칸으로 되돌리기'}</Button>{/if}
  </div>
{:else}
  <p class="m-0 text-sm font-bold">{item.kind === 'remove' ? '삭제: ' : item.kind === 'edit' ? '수정: ' : ''}휴대폰에 저장됨 · 아직 보내지 않았습니다</p>
  <Button variant="outline" class="mt-2" onclick={() => run(true)}>지금 보내기</Button>
{/if}
