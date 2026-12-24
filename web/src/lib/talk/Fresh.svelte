<script lang="ts">
  // 화면을 열 때·돌아올 때·연결될 때 서버에서 새로 받는다. 못 받으면 전에 받은 것을 보여준다고 말한다.
  import { onMount } from 'svelte';
  import { checkSession } from '../account/session';
  import { Button } from '../ui/button';

  let { fetch }: { fetch: () => Promise<unknown> } = $props();
  let failed = $state(false);

  async function load() {
    try {
      // 쿠키의 주인이 이 저장소의 주인일 때만 받는다
      if ((await checkSession()) !== 'ok') throw new Error();
      await fetch();
      failed = false;
    } catch {
      failed = true;
    }
  }
  onMount(() => {
    const again = () => document.visibilityState === 'visible' && void load();
    addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    void load();
    return () => {
      removeEventListener('online', again);
      document.removeEventListener('visibilitychange', again);
    };
  });
</script>

<!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
<div role="status" class="empty:sr-only">
  {#if failed}
    <p class="m-0 font-bold">서버에서 새로 받지 못했습니다. 전에 받은 내용만 보입니다.</p>
    <Button variant="outline" class="mt-2" onclick={load}>새로 받기</Button>
  {/if}
</div>
