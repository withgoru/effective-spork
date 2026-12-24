<script lang="ts">
  // 휴대폰 알림 켜기. 허용은 버튼을 누른 때에만 묻는다. compact(처음 화면)는 켤 수 있을 때만 보인다.
  import { onMount } from 'svelte';
  import { session } from '../account/state.svelte';
  import { Button } from '../ui/button';
  import { pushState, turnOff, turnOn, type Push } from './push';

  let { compact = false }: { compact?: boolean } = $props();
  const uid = $props.id();
  const evaluator = $derived(!!session.account?.userId && session.account.role === 'evaluator');
  let push = $state.raw<Push>();
  let busy = $state(false);
  let failed = $state(false);
  const mode = $derived(push?.state);
  const shown = $derived(evaluator && !!mode && mode !== 'unavailable' && (!compact || mode === 'off' || mode === 'ios-install'));

  async function load() {
    push = (await pushState()) ?? push;
  }
  async function change(to: 'on' | 'off') {
    busy = true;
    failed = false;
    try {
      if (to === 'on') push = { ...push!, state: await turnOn(push!.publicKey) };
      else {
        await turnOff();
        push = { ...push!, state: 'off' };
      }
    } catch {
      failed = true;
    }
    busy = false;
  }

  onMount(() => {
    if (!evaluator) return;
    // 휴대폰 설정에서 바꾸고 돌아오면 다시 본다
    const again = () => document.visibilityState === 'visible' && !busy && void load();
    document.addEventListener('visibilitychange', again);
    addEventListener('online', again);
    void load();
    return () => {
      document.removeEventListener('visibilitychange', again);
      removeEventListener('online', again);
    };
  });
</script>

{#if shown}
  <section class="rule flex flex-col gap-2" aria-labelledby={uid}>
    <h2 id={uid} class="m-0 text-lg">휴대폰 알림</h2>
    {#if mode === 'on'}
      <p class="m-0">알림을 받고 있습니다. 새 공지, 문의 답변, 새 설문을 알려 드립니다.</p>
      <Button variant="outline" class="self-start" disabled={busy} onclick={() => change('off')}>알림 끄기</Button>
    {:else if mode === 'off'}
      <p class="m-0">새 공지, 문의 답변, 새 설문이 있으면 휴대폰에 알려 드립니다.</p>
      <p class="m-0">아래 단추를 누르면 휴대폰이 알림을 허용할지 묻습니다. <strong>'허용'</strong>을 눌러 주세요.</p>
      <Button size="lg" variant="outline" class="w-full" disabled={busy} onclick={() => change('on')}>알림 받기</Button>
    {:else if mode === 'ios-install'}
      <p class="m-0">아이폰·아이패드는 <strong>홈 화면에 설치한 앱</strong>에서만 알림을 받을 수 있습니다(iOS 16.4 이상).</p>
      <ol class="m-0 list-decimal pl-6">
        <li>Safari에서 '공유' 단추를 누릅니다.</li>
        <li>'홈 화면에 추가'를 누릅니다.</li>
        <li>홈 화면에 생긴 앱을 열어 다시 로그인한 뒤 '알림 받기'를 누릅니다.</li>
      </ol>
      <p class="m-0">아직 보내지 않은 내용이 있으면, 여기에서 먼저 보낸 뒤 옮겨 주세요.</p>
    {:else if mode === 'denied'}
      <p class="m-0 font-bold">이 휴대폰에서 알림이 차단되어 있습니다.</p>
      <p class="m-0">휴대폰의 설정 → 알림(또는 브라우저의 사이트 설정 → 알림)에서 이 앱을 허용한 뒤 다시 열어 주세요. 새 공지는 앱을 열면 볼 수 있습니다.</p>
    {:else}
      <p class="m-0">이 브라우저에서는 알림을 받을 수 없습니다. 새 공지는 앱을 열면 볼 수 있습니다. 아이폰은 iOS 16.4 이상이 필요합니다.</p>
    {/if}
    <!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
    <p role="status" class="m-0 font-bold empty:sr-only">{failed ? '알림 설정을 바꾸지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.' : busy ? '설정하는 중…' : ''}</p>
  </section>
{/if}
