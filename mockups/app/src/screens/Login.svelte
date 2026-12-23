<script>
  // autofill-sign-in-form, sms-otp-form 지침: 입력창 하나, numeric, one-time-code, 붙여넣기 허용, 자동 제출 안 함
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Icon from '$lib/components/app/Icon.svelte';
  import { app } from '$lib/store.svelte.js';
  import { load, save } from '$lib/auth.js';
  const DEMO = '123456';
  const stored = load();
  let step = $state(stored.step ?? 'email'), email = $state(stored.email ?? '');
  let code = $state(''), error = $state('');

  async function go(next) {
    step = next; error = ''; code = '';
    save({ step, email });
    await tick();
    document.getElementById(next === 'code' ? 'code' : 'email')?.focus();
  }
  function send(event) { event.preventDefault(); go('code'); }
  async function verify(event) {
    event.preventDefault();
    if (code !== DEMO) {
      error = code.length < 6 ? '숫자 6자리를 입력해 주세요.' : '코드가 맞지 않거나 시간이 지났습니다. 다시 확인해 주세요.';
      await tick();
      return document.getElementById('code').focus();
    }
    save({ loggedIn: true, email });
    if (app.server) Object.assign(app, app.server, { server: null }); // 제출한 평가를 서버에서 받아 온다
    app.loggedIn = true;
    app.status = '';
    await tick();
    document.getElementById('content').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function resend() { app.status = ''; setTimeout(() => (app.status = '코드를 다시 보냈습니다'), 100); }
</script>

<h1>로그인</h1>
{#if step === 'email'}
  <form class="flex flex-col gap-4" onsubmit={send}>
    <div class="flex flex-col gap-2">
      <label class="font-bold" for="email">이메일</label>
      <p id="email-hint" class="m-0 text-muted-foreground">운영자가 등록한 이메일을 적어 주세요. 접속 코드를 보내 드립니다.</p>
      <Input id="email" name="email" type="email" autocomplete="username" spellcheck="false" enterkeyhint="send" required aria-describedby="email-hint" bind:value={email} />
    </div>
    <Button type="submit" size="lg"><Icon name="send" />접속 코드 받기</Button>
  </form>
  <Button variant="ghost" onclick={() => go('code')}>운영자에게 받은 코드가 있어요</Button>
{:else}
  <form class="flex flex-col gap-4" novalidate onsubmit={verify}>
    <div class="flex flex-col gap-2">
      <label class="font-bold" for="code">접속 코드 6자리</label>
      <p id="code-hint" class="m-0 text-muted-foreground">
        {#if email}<strong class="break-all">{email}</strong>이(가) 등록되어 있으면 코드를 보냅니다.{:else}운영자에게 받은 코드를 적어 주세요.{/if}
        메일 앱에 다녀와도 이 화면은 그대로입니다. <span class="font-bold">(시안 코드: {DEMO})</span>
      </p>
      {#if error}<p id="code-error" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>{/if}
      <input id="code" name="code" class="code-input" type="text" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="done" required
        aria-describedby={error ? 'code-hint code-error' : 'code-hint'} aria-invalid={error ? 'true' : undefined}
        value={code} oninput={(e) => { code = e.currentTarget.value.replace(/\D/g, '').slice(0, 6); e.currentTarget.value = code; error = ''; }} />
    </div>
    <Button type="submit" size="lg">로그인</Button>
  </form>
  {#if email}
    <p class="m-0 text-muted-foreground">메일이 안 보이면 스팸함을 확인하거나, 운영자에게 코드를 받아 위 칸에 입력해 주세요.</p>
    <Button variant="outline" onclick={resend}>코드 다시 보내기</Button>
  {/if}
  <Button variant="ghost" onclick={() => go('email')}><Icon name="arrow-left" />이메일 다시 입력</Button>
{/if}
