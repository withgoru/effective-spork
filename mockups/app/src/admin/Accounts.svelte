<script>
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Heading from '$lib/components/app/Heading.svelte';
  import BulkRegister from './BulkRegister.svelte';
  import { accounts, cohorts } from './members.svelte.js';
  import { announce, ui } from './data.svelte.js';
  const operator = $derived(ui.role === '운영자');
  const open = $derived(cohorts.filter((c) => c.status !== '종료'));
  let role = $state('평가자'), error = $state(''), target = $state(null), code = $state('');
  let codeDialog, outDialog, emailInput = $state(null);

  async function register(event) {
    event.preventDefault();
    const form = event.target, data = Object.fromEntries(new FormData(form));
    if (accounts.some((a) => a.email === data.email)) {
      error = '이미 등록된 이메일입니다.';
      await tick();
      return emailInput.focus();
    }
    accounts.push({ email: data.email, name: data.name.trim(), role: data.role, cohort: data.cohort ?? '전체', active: true });
    error = '';
    form.reset();
    role = '평가자';
    announce(`${data.name} 계정을 등록했습니다. (시안)`);
  }
  async function issue(account) { target = account; code = String(100000 + Math.floor(Math.random() * 900000)); await tick(); codeDialog.showModal(); }
  async function askOut(account) { target = account; await tick(); outDialog.showModal(); }
  function out(event) { if (event.submitter?.value === 'ok') announce(`${target.name}의 로그아웃을 요청했습니다. 휴대폰이 연결되면 내용을 지웁니다. (시안)`); }
</script>

<Heading>계정</Heading>
<p class="m-0">계정 등록, 접속 코드 발급, 기기 로그아웃은 <strong>운영자</strong>만 할 수 있습니다. 직접 가입은 없습니다.</p>
<p class="m-0">운영자 계정은 서버에서만 지정합니다. 화면에서 승급하거나 가입할 수 없습니다.</p>

{#if operator}
<span class="op-tag">운영자 전용</span>

<form class="rule flex flex-col gap-3" aria-label="새 계정 등록" onsubmit={register}>
  <h2 class="m-0 text-lg">새 계정 등록</h2>
  <div class="fields">
    <div class="field"><label for="a-name">이름 (필수)</label><Input id="a-name" data-draft name="name" required pattern=".*\S.*" autocomplete="off" /></div>
    <div class="field"><label for="a-email">이메일 (필수)</label><Input id="a-email" data-draft name="email" type="email" required autocomplete="off" bind:ref={emailInput} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? 'a-error' : undefined} oninput={() => (error = '')} />
      {#if error}<p id="a-error" class="m-0 font-bold text-destructive">{error}</p>{/if}</div>
    <div class="field"><label for="a-role">역할</label><NativeSelect id="a-role" name="role" bind:value={role}><option>평가자</option><option>관리자</option></NativeSelect></div>
    {#if role === '평가자'}
      <div class="field"><label for="a-cohort">기수</label><NativeSelect id="a-cohort" name="cohort">{#each open as c}<option>{c.name}</option>{/each}</NativeSelect></div>
    {/if}
  </div>
  <Button type="submit" class="self-start">등록</Button>
</form>

<BulkRegister />
{/if}

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="table-wrapper" tabindex="0" role="region" aria-labelledby="a-caption">
  <table>
    <caption id="a-caption">등록된 계정 {accounts.length}개</caption>
    <thead><tr><th scope="col">이름</th><th scope="col">이메일</th><th scope="col">역할</th><th scope="col">기수</th><th scope="col">상태</th>{#if operator}<th scope="col">관리</th>{/if}</tr></thead>
    <tbody>
      {#each accounts as a (a.email)}
        <tr>
          <th scope="row">{a.name}</th><td>{a.email}</td><td>{a.role}</td><td>{a.cohort}</td><td>{a.active ? '사용 중' : '비활성'}</td>
          {#if operator}
            <td><div class="flex gap-2">
              <Button variant="outline" onclick={() => issue(a)}>접속 코드<span class="visually-hidden"> 발급: {a.name}</span></Button>
              <Button variant="outline" onclick={() => askOut(a)}>로그아웃<span class="visually-hidden"> 시키기: {a.name}</span></Button>
            </div></td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<dialog bind:this={codeDialog} aria-labelledby="code-title" class="sheet wide">
  <h1 id="code-title">{target?.name} 접속 코드</h1>
  <p class="text-center text-3xl font-bold tracking-widest">{code}</p>
  <p>메일을 받지 못할 때만 알려주세요. 한 번만 쓸 수 있고 잠시 뒤 만료됩니다.</p>
  <form method="dialog" class="flex justify-end"><Button type="submit" autofocus>닫기</Button></form>
</dialog>

<dialog bind:this={outDialog} aria-labelledby="out-title" class="sheet wide">
  <h1 id="out-title">{target?.name}의 모든 기기에서 로그아웃할까요?</h1>
  <p>휴대폰을 잃어버렸을 때 씁니다. 다시 쓰려면 새로 로그인해야 합니다.</p>
  <p>휴대폰에 저장된 내용은 <strong>보내지 않은 것까지 모두 삭제되며 되돌릴 수 없습니다.</strong></p>
  <p>휴대폰이 서버에 연결될 때 적용됩니다. 오프라인이면 그때까지 내용이 남아 있습니다.</p>
  <form method="dialog" class="flex flex-wrap justify-end gap-2" onsubmit={out}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">삭제하고 로그아웃</Button>
  </form>
</dialog>
