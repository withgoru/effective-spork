<script lang="ts">
  // 도중 정차역 추가·삭제. 삭제는 확인을 받은 뒤에 알린다. 저장 방식은 모른다.
  import { Button } from '../ui/button';

  type Props = {
    /** 지금 보고 있는 정차역의 이름. 있고 onremove도 있으면 삭제 버튼을 보인다. */
    name?: string;
    disabled?: boolean;
    onadd: () => void;
    onremove?: () => void;
  };
  let { name, disabled = false, onadd, onremove }: Props = $props();
  const id = $props.id();
  let dialog = $state<HTMLDialogElement>();

  function remove() {
    dialog?.close();
    onremove?.();
  }
</script>

<div class="flex flex-col gap-2">
  <Button variant="outline" size="lg" {disabled} onclick={onadd}>+ 도중 정차역 추가</Button>
  {#if name && onremove}
    <Button variant="outline" size="lg" class="text-destructive" aria-haspopup="dialog" {disabled} onclick={() => dialog?.showModal()}>{name} 삭제</Button>
  {/if}
</div>

{#if name && onremove}
  <!-- 화면에서 되돌릴 수 없으므로 확인한다. 초점은 취소에 둔다(dialog 지침) -->
  <dialog bind:this={dialog} class="m-auto w-[min(22rem,calc(100%-2rem))] rounded-xl border border-border bg-card p-4 text-foreground" aria-labelledby="{id}-title" aria-describedby="{id}-text">
    <div class="flex flex-col gap-3">
      <h1 id="{id}-title" class="m-0 text-xl">‘{name}’ 항목을 삭제할까요?</h1>
      <p id="{id}-text" class="m-0">이 정차역에 입력한 내용은 평가에서 빠지며, 다시 불러올 수 없습니다.</p>
      <Button size="lg" autofocus onclick={() => dialog?.close()}>취소</Button>
      <Button size="lg" variant="destructive" class="border-destructive" onclick={remove}>삭제하기</Button>
    </div>
  </dialog>
{/if}
