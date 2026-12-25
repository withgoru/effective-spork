<script lang="ts">
  // autofill-sign-in-form, sms-otp-form 지침: 입력창 하나, numeric, one-time-code, 붙여넣기 허용, 자동 제출 안 함
  import { onMount, tick } from 'svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import sendIcon from 'iconoir/icons/regular/send-mail.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import DisplaySettings from '../screen/DisplaySettings.svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { Input } from '../ui/input';
  import { APP_TITLE, SERVICE_NAME } from '../name';
  import { logIn, request, restart, takeNotice } from './session';
  import { session } from './state.svelte';
  import { readAccount } from './store';

  /** 메일 앱에 다녀오거나 새로 열려도 같은 화면이 남게 한다. 코드는 저장하지 않는다. */
  const KEY = 'effective-spork-login';
  function stored(): { step?: 'email' | 'code'; email?: string; sent?: boolean } {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }
  const saved = stored();
  const current = $derived(session.account?.userId ? session.account : undefined);
  let step = $state<'email' | 'code'>(saved.step ?? 'email');
  let email = $state(saved.email ?? (session.account?.userId ? session.account.email : ''));
  /** 메일을 청한 화면인지. 운영자 코드로 온 화면에는 이메일 칸을 함께 둔다. */
  let sent = $state(saved.sent ?? false);
  let code = $state(''), totp = $state(''), staff = $state(false);
  let error = $state(''), note = $state(''), busy = $state(false);
  let notice = $state('');

  const remember = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ step, email, sent }));
    } catch {}
  };
  const messages: Record<string, string> = {
    offline: '인터넷에 연결하지 못했습니다. 연결을 확인하고 다시 눌러 주세요.',
    invalid_code: '코드가 맞지 않거나 시간이 지났습니다. 이메일과 코드를 확인해 주세요.',
    too_many_attempts: '여러 번 틀려 잠시 막혔습니다. 운영자에게 코드를 받아 입력하거나 나중에 다시 해 주세요.',
    too_many_requests: '코드를 너무 자주 청했습니다. 잠시 뒤 다시 눌러 주세요.',
    invalid_totp: '인증 앱의 숫자가 맞지 않습니다. 새로 보이는 6자리를 입력해 주세요.',
    totp_not_enrolled: '이 계정은 추가 인증 등록이 필요합니다. 서버 담당자에게 알려 주세요.',
    invalid_request: '이메일 주소를 다시 확인해 주세요.'
  };
  const explain = (code: string) => messages[code] ?? `로그인하지 못했습니다. 잠시 뒤 다시 해 주세요. (${code})`;

  async function focus(id: string) {
    await tick();
    document.getElementById(id)?.focus();
  }
  async function go(next: 'email' | 'code', mailed = false) {
    step = next;
    sent = mailed;
    code = totp = error = note = '';
    staff = false;
    remember();
    await focus(next === 'email' || !sent ? 'email' : 'code');
  }
  /** 메일 코드를 청한다. 성공하면 true. */
  async function mail(): Promise<boolean> {
    error = note = '';
    busy = true;
    const reply = await request('POST', '/login/code', { email: email.trim() });
    busy = false;
    if (reply?.status === 202) return true;
    error = explain(!reply ? 'offline' : ((reply.data as { detail?: { code?: string } } | undefined)?.detail?.code ?? String(reply.status)));
    return false;
  }
  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (!busy && (await mail())) await go('code', true);
  }
  async function resend() {
    if (!busy && (await mail())) note = '코드를 다시 보냈습니다. 전에 받은 코드는 쓸 수 없습니다.';
  }
  async function verify(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    error = note = '';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return void ((error = '이메일 주소를 적어 주세요.'), focus('email'));
    if (code.length !== 6 && code.length !== 8) return void ((error = '접속 코드는 숫자 6자리 또는 8자리입니다.'), focus('code'));
    if (staff && totp.length !== 6) return void ((error = '인증 앱의 숫자 6자리를 입력해 주세요.'), focus('totp'));
    remember();
    busy = true;
    const result = await logIn(email.trim(), code, staff ? totp : '').catch(() => ({ ok: false as const, status: 0, code: 'storage' }));
    busy = false;
    if (result.ok) {
      try {
        localStorage.removeItem(KEY);
      } catch {}
      // 같은 계정의 다시 로그인이면 새로 열지 않는다. 저장하지 못해 메모리에만 있는 입력이 남아야 한다.
      const now = readAccount();
      if (current && !result.wiped && now?.userId === current.userId) {
        session.account = now;
        session.needLogin = '';
        session.asking = false;
        return;
      }
      return restart(result.wiped ? 'remote' : undefined);
    }
    if (result.code === 'totp_required') {
      staff = true;
      return void focus('totp');
    }
    if (result.code === 'invalid_totp') totp = '';
    error = explain(result.code);
    await focus(result.code === 'invalid_totp' ? 'totp' : 'code');
  }
  const digits = (e: Event & { currentTarget: HTMLInputElement }, max: number) => {
    const value = e.currentTarget.value.replace(/\D/g, '').slice(0, max);
    e.currentTarget.value = value;
    error = '';
    return value;
  };
  function cancel() {
    try {
      localStorage.removeItem(KEY);
    } catch {}
    session.asking = false;
  }

  onMount(() => {
    notice = takeNotice();
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main h1')?.focus();
  });
</script>

<svelte:head><title>로그인 | {APP_TITLE}</title></svelte:head>

<header class="sticky top-0 z-[1] border-b border-[var(--silver)] bg-background pt-[env(safe-area-inset-top)]">
  <div class="mx-auto flex min-h-16 max-w-xl flex-wrap items-center justify-between gap-2 px-4 py-1">
    <p class="m-0 font-bold">{SERVICE_NAME}{#if !__SYNC__} <span class="text-sm font-normal text-muted-foreground">시험판</span>{/if}</p>
    <DisplaySettings />
  </div>
</header>

{#snippet problem()}
  <!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
  <p id="login-error" class="with-icon m-0 font-bold text-destructive empty:sr-only" role="alert">{#if error}<Icon svg={warningIcon} />{error}{/if}</p>
{/snippet}

{#snippet emailField(hint: string, enter: 'send' | 'next')}
  <div class="flex flex-col gap-2">
    <label class="font-bold" for="email">이메일</label>
    <p id="email-hint" class="m-0 text-muted-foreground">{hint}</p>
    <Input id="email" name="email" type="email" autocomplete="username" spellcheck="false" enterkeyhint={enter} required aria-describedby="email-hint" value={email} oninput={(e) => ((email = e.currentTarget.value), (error = ''))} />
  </div>
{/snippet}

<main class="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-4 pb-24">
  <h1 class="m-0" tabindex="-1">로그인</h1>
  {#if notice === 'logout'}
    <p class="rule m-0 font-bold" role="status">로그아웃했습니다. 이 휴대폰의 내용은 삭제했습니다.</p>
  {:else if notice === 'remote'}
    <p class="rule-danger m-0 font-bold" role="alert">운영자가 이 기기를 로그아웃해 휴대폰의 내용을 삭제했습니다.</p>
  {/if}
  {#if current}
    <p class="m-0">다시 로그인해도 휴대폰에 저장한 내용은 그대로입니다. 다른 계정으로 로그인하면 지금 내용은 보내지 않고 휴대폰에 남겨 둡니다.</p>
  {/if}

  {#if step === 'email'}
    <form class="flex flex-col gap-4" onsubmit={send}>
      {@render emailField('운영자가 등록한 이메일을 적어 주세요. 접속 코드를 보내 드립니다.', 'send')}
      {@render problem()}
      <Button type="submit" size="lg" aria-disabled={busy}><Icon svg={sendIcon} />접속 코드 받기</Button>
    </form>
    <Button variant="ghost" class="h-auto min-h-12 whitespace-normal" onclick={() => go('code')}>운영자에게 받은 코드가 있어요</Button>
  {:else}
    <form class="flex flex-col gap-4" novalidate onsubmit={verify}>
      {#if !sent}{@render emailField('운영자가 등록한 이메일을 적어 주세요.', 'next')}{/if}
      <div class="flex flex-col gap-2">
        <label class="font-bold" for="code">접속 코드</label>
        <p id="code-hint" class="m-0 text-muted-foreground">
          {#if sent}<strong class="break-all">{email}</strong> 주소가 등록되어 있으면 6자리 코드를 보냅니다. 메일 앱에 다녀와도 이 화면은 그대로입니다. 운영자에게 받은 8자리 코드도 됩니다.
          {:else}운영자에게 받은 8자리 코드(또는 메일로 받은 6자리)를 적어 주세요.{/if}
        </p>
        <input id="code" name="code" class="code-input" type="text" inputmode="numeric" autocomplete="one-time-code" enterkeyhint={staff ? 'next' : 'done'} required
          aria-describedby="code-hint login-error" aria-invalid={error && !staff ? 'true' : undefined}
          value={code} oninput={(e) => (code = digits(e, 8))} />
      </div>
      {#if staff}
        <div class="flex flex-col gap-2">
          <label class="font-bold" for="totp">인증 앱의 6자리</label>
          <p id="totp-hint" class="m-0 text-muted-foreground">관리자·운영자 계정은 인증 앱의 숫자도 필요합니다.</p>
          <input id="totp" name="totp" class="code-input" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" required
            aria-describedby="totp-hint login-error" aria-invalid={error ? 'true' : undefined} value={totp} oninput={(e) => (totp = digits(e, 6))} />
        </div>
      {/if}
      {@render problem()}
      <p class="m-0 font-bold empty:sr-only" role="status">{busy ? '확인하는 중…' : note}</p>
      <Button type="submit" size="lg" aria-disabled={busy}>로그인</Button>
    </form>
    {#if sent}
      <p class="m-0 text-muted-foreground">메일이 안 보이면 스팸함을 확인하거나, 운영자에게 코드를 받아 위 칸에 입력해 주세요.</p>
      <Button variant="outline" aria-disabled={busy} onclick={resend}>코드 다시 보내기</Button>
    {/if}
    <Button variant="ghost" onclick={() => go('email')}><Icon svg={arrowLeft} />이메일 다시 입력</Button>
  {/if}
  {#if current}<Button variant="outline" size="lg" onclick={cancel}>작성 화면으로 돌아가기</Button>{/if}
</main>
