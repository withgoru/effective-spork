<script lang="ts">
  import { onMount } from 'svelte';
  import { version } from '$app/env';

  let { loads, loadedAt }: { loads: number; loadedAt: string } = $props();
  let installed = $state('');
  let offline = $state('준비 중');
  let persisted = $state('확인 중');

  onMount(() => {
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
    installed = standalone ? '설치한 앱' : '브라우저';
    if (navigator.serviceWorker) navigator.serviceWorker.ready.then(() => (offline = '준비됨'));
    else offline = '지원하지 않음';
    // 저장 공간을 임의로 비우지 않도록 요청
    if (navigator.storage?.persist) navigator.storage.persist().then((ok) => (persisted = ok ? '허용됨' : '허용 안 됨'), () => (persisted = '확인할 수 없음'));
    else persisted = '지원하지 않음';
  });
</script>

<details class="border-t border-[var(--silver)] pt-2">
  <summary class="min-h-12 content-center text-muted-foreground">{__SYNC__ ? '앱 정보' : '시험 정보'} <span class="text-sm font-normal">· 버전 {version}</span></summary>
  <dl class="m-0 pb-2 [&_dd]:m-0 [&_dd]:mb-2 [&_dd]:font-bold">
    <dt>실행 방식</dt><dd>{installed}</dd>
    <dt>인터넷 없이 열기</dt><dd>{offline}</dd>
    <dt>저장 공간 보호</dt><dd>{persisted}</dd>
    <dt>앱을 새로 연 횟수</dt><dd>{loads ? `${loads}번 (마지막 ${loadedAt})` : '확인할 수 없음'}</dd>
    <dt>버전</dt><dd>{version}</dd>
  </dl>
</details>
