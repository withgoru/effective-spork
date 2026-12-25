<script lang="ts">
  // persistent-toast-notifications 지침: 화면 아래의 알림. 영역은 말이 생기기 전부터 있어야 읽힌다.
  import { announcer } from '../staff/ui.svelte';
</script>

<div role="status" class="safe-x pointer-events-none fixed inset-x-0 bottom-0 z-[4] flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
  {#if announcer.text}<p class="m-0 rounded-lg bg-[var(--ink)] px-4 py-2 font-bold text-[var(--surface)]">{announcer.text}</p>{/if}
</div>
