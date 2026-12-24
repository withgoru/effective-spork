<script lang="ts">
  // dialog 지침: 네이티브 modal, 제목으로 이름, 되돌리기 어려운 일은 안전한 쪽(취소)에 초점
  import type { Snippet } from 'svelte';

  let { title, children, onclose }: { title: string; children: Snippet; onclose?: () => void } = $props();
  const uid = $props.id();
  let dialog: HTMLDialogElement;

  export const show = () => dialog.showModal();
  export const close = () => dialog.close();
</script>

<dialog bind:this={dialog} {onclose} class="sheet wide" aria-labelledby="{uid}-title">
  <h1 id="{uid}-title" class="mt-0 text-xl">{title}</h1>
  {@render children()}
</dialog>
