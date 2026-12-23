<script>
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Input } from '$lib/components/ui/input';
  // 입력 → 확인 → 등록. 확인하기 전에는 아무것도 저장하지 않는다.
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import Icon from '$lib/components/app/Icon.svelte';
  import { accounts, cohorts } from './members.svelte.js';
  import { announce } from './data.svelte.js';
  import { parse, decode } from './bulk.js';
  const open = $derived(cohorts.filter((c) => c.status !== '종료'));
  let text = $state(''), role = $state('평가자'), cohort = $state('제8기'), rows = $state(null), error = $state('');
  const good = $derived(rows?.filter((r) => !r.problem) ?? []);
  const bad = $derived((rows?.length ?? 0) - good.length);
  const reset = () => { rows = null; error = ''; };

  async function load(event) {
    const file = event.target.files[0];
    if (!file) return;
    text = decode(await file.arrayBuffer());
    reset();
    await check();
    event.target.value = '';
  }
  async function check(event) {
    event?.preventDefault();
    const found = parse(text, new Set(accounts.map((a) => a.email.toLowerCase())));
    error = found.length ? '' : '읽을 수 있는 줄이 없습니다. 이름과 이메일을 붙여넣어 주세요.';
    rows = found.length ? found : null;
    await tick();
    document.getElementById(rows ? 'bulk-result' : 'bulk-text')?.focus();
  }
  function register() {
    const count = good.length;
    for (const r of good) accounts.push({ email: r.email, name: r.name, role, cohort: role === '평가자' ? cohort : '전체', active: true });
    text = '';
    reset();
    announce(`${count}명을 등록했습니다. (시안)`);
    document.getElementById('bulk-text').focus();
  }
</script>

<form class="rule flex flex-col gap-3" aria-labelledby="bulk-title" onsubmit={check}>
  <h2 id="bulk-title" class="m-0 text-lg">여러 명 한 번에 등록</h2>
  <div class="field">
    <label for="bulk-text">이름과 이메일 (한 줄에 한 명)</label>
    <p id="bulk-hint" class="m-0 text-muted-foreground">시트에서 두 열을 복사해 붙여넣거나 "홍길동, hong@example.com"처럼 적어 주세요.</p>
    <Textarea id="bulk-text" data-draft rows={5} spellcheck="false" bind:value={text} oninput={reset} aria-describedby={error ? 'bulk-hint bulk-error' : 'bulk-hint'} />
  </div>
  <div class="field"><label for="bulk-file">또는 CSV 파일 고르기</label><Input id="bulk-file" type="file" accept=".csv,.tsv,.txt,text/csv" onchange={load} /></div>
  <div class="fields">
    <div class="field"><label for="bulk-role">역할</label><NativeSelect id="bulk-role" bind:value={role}><option>평가자</option><option>관리자</option></NativeSelect></div>
    {#if role === '평가자'}
      <div class="field"><label for="bulk-cohort">기수</label><NativeSelect id="bulk-cohort" bind:value={cohort}>{#each open as c}<option>{c.name}</option>{/each}</NativeSelect></div>
    {/if}
  </div>
  {#if error}<p id="bulk-error" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>{/if}
  <Button type="submit" variant="outline" class="self-start">내용 확인</Button>

  {#if rows}
    <h3 id="bulk-result" tabindex="-1" class="m-0 text-lg">총 {rows.length}명 · 등록 가능 {good.length}명{bad ? ` · 제외 ${bad}명` : ''}</h3>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="table-wrapper max-h-96" tabindex="0" role="region" aria-labelledby="bulk-result">
      <table>
        <caption class="visually-hidden">등록 전 확인</caption>
        <thead><tr><th scope="col">번호</th><th scope="col">확인 결과</th><th scope="col">이름</th><th scope="col">이메일</th></tr></thead>
        <tbody>
          {#each rows as r, i}
            <tr><td>{i + 1}</td>
              <td>{#if r.problem}<strong class="text-destructive">⚠ {r.problem} (제외)</strong>{:else}등록 가능{/if}</td>
              <th scope="row">{r.name || '-'}</th><td>{r.email || '-'}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if good.length}
      <Button class="self-start" onclick={register}>{role === '평가자' ? `${cohort} ` : ''}{role} {good.length}명 등록</Button>
    {/if}
  {/if}
</form>
