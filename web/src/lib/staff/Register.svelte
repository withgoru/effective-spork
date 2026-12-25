<script lang="ts">
  // 운영자의 계정 등록. 여러 명은 입력 → 확인 → 등록이며, 확인하기 전에는 아무것도 저장하지 않는다.
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import { clearValidation } from '../ui/control';
  import { Input } from '../ui/input';
  import { NativeSelect } from '../ui/native-select';
  import { Textarea } from '../ui/textarea';
  import { ApiError, call, explain, roleNames, type Cohort, type User } from './api';
  import { decode, parse, type Parsed } from './bulk';
  import Problem from './Problem.svelte';
  import { announcer } from './ui.svelte';

  let { registered, cohorts, ondone }: { registered: User[]; cohorts: Cohort[]; ondone: () => Promise<void> } = $props();
  const open = $derived(cohorts.filter((c) => c.status !== 'ended'));
  let one = $state({ name: '', email: '', role: 'evaluator', cohort: '' });
  let many = $state({ text: '', role: 'evaluator', cohort: '' });
  let rows = $state.raw<Parsed[]>();
  const good = $derived(rows?.filter((r) => !r.problem) ?? []);
  let error = $state(''), bulkError = $state(''), busy = $state(false);

  /** 등록하고, 평가자면 고른 기수에 넣는다 */
  async function register(list: { name: string; email: string }[], role: string, cohort: string): Promise<void> {
    const made = await call<{ users: User[] }>('POST', '/users', { users: list.map((u) => ({ name: u.name, email: u.email, role })) });
    let message = `${list.length}명을 등록했습니다.`;
    if (role === 'evaluator' && cohort) {
      await call('POST', `/cohorts/${cohort}/members`, { userIds: made.users.map((u) => u.id) }).catch((e) => {
        message += ` 기수에는 넣지 못했습니다. 기수 화면에서 넣어 주세요. (${explain(e)})`;
      });
    }
    announcer.say(message);
    await ondone();
  }
  const taken = (e: unknown) => (e instanceof ApiError && e.code === 'email_taken' && Array.isArray(e.detail.emails) ? `${e.message} (${e.detail.emails.join(', ')})` : explain(e));

  async function addOne(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget as HTMLFormElement;
    busy = true;
    error = '';
    try {
      await register([{ name: one.name.trim(), email: one.email.trim() }], one.role, one.cohort);
      one.name = one.email = '';
      await tick();
      clearValidation(form);
    } catch (e) {
      error = taken(e);
    } finally {
      busy = false;
    }
  }
  async function preview(event?: SubmitEvent) {
    event?.preventDefault();
    const found = parse(many.text, new Set(registered.map((u) => u.email.toLowerCase())));
    bulkError = !found.length ? '읽을 수 있는 줄이 없습니다. 이름과 이메일을 붙여넣어 주세요.' : found.length > 200 ? '한 번에 200명까지 등록합니다. 나눠 주세요.' : '';
    rows = bulkError ? undefined : found;
    await tick();
    document.getElementById(rows ? 'bulk-result' : 'bulk-text')?.focus();
  }
  async function load(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    many.text = decode(await file.arrayBuffer());
    input.value = '';
    await preview();
  }
  async function addMany() {
    if (busy) return;
    busy = true;
    bulkError = '';
    try {
      await register(good, many.role, many.cohort);
      many.text = '';
      rows = undefined;
      document.getElementById('bulk-text')?.focus();
    } catch (e) {
      bulkError = taken(e);
    } finally {
      busy = false;
    }
  }
</script>

{#snippet role(id: string, form: { role: string; cohort: string })}
  <div class="field"><label for="{id}-role">역할</label>
    <NativeSelect id="{id}-role" value={form.role} onchange={(e) => ((form.role = e.currentTarget.value), (rows = undefined))}>
      <option value="evaluator">{roleNames.evaluator}</option><option value="admin">{roleNames.admin}</option>
    </NativeSelect></div>
  {#if form.role === 'evaluator'}
    <div class="field"><label for="{id}-cohort">기수</label>
      <NativeSelect id="{id}-cohort" value={form.cohort} onchange={(e) => (form.cohort = e.currentTarget.value)}>
        <option value="">나중에 정함</option>{#each open as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </NativeSelect></div>
  {/if}
{/snippet}

<form class="rule flex flex-col gap-3" aria-label="새 계정 등록" onsubmit={addOne}>
  <h2 class="m-0 text-lg">새 계정 등록</h2>
  <p class="m-0 text-muted-foreground">운영자 계정은 서버에서만 지정합니다.</p>
  <div class="fields">
    <div class="field"><label for="a-name">이름 (필수)</label><Input id="a-name" required pattern=".*\S.*" maxlength={100} autocomplete="off" value={one.name} oninput={(e) => (one.name = e.currentTarget.value)} /></div>
    <div class="field"><label for="a-email">이메일 (필수)</label><Input id="a-email" type="email" required autocomplete="off" value={one.email} oninput={(e) => (one.email = e.currentTarget.value)} /></div>
    {@render role('a', one)}
  </div>
  <Problem text={error} />
  <Button type="submit" class="self-start" aria-disabled={busy}>등록</Button>
</form>

<details class="rule">
  <summary>여러 명 한 번에 등록</summary>
  <form class="flex flex-col gap-3" aria-label="여러 명 등록" onsubmit={preview}>
    <div class="field">
      <label for="bulk-text">이름과 이메일 (한 줄에 한 명)</label>
      <p id="bulk-hint" class="m-0 text-muted-foreground">시트에서 두 열을 복사해 붙여넣거나 "홍길동, hong@example.com"처럼 적어 주세요.</p>
      <Textarea id="bulk-text" rows={5} spellcheck="false" value={many.text} oninput={(e) => ((many.text = e.currentTarget.value), (rows = undefined), (bulkError = ''))} aria-describedby="bulk-hint" />
    </div>
    <div class="field"><label for="bulk-file">또는 CSV 파일 고르기</label><Input id="bulk-file" type="file" accept=".csv,.tsv,.txt,text/csv" onchange={load} /></div>
    <div class="fields">{@render role('bulk', many)}</div>
    <Problem text={bulkError} />
    <Button type="submit" variant="outline" class="self-start">내용 확인</Button>
  </form>
  {#if rows}
    <h3 id="bulk-result" tabindex="-1">총 {rows.length}명 · 등록 가능 {good.length}명{rows.length > good.length ? ` · 제외 ${rows.length - good.length}명` : ''}</h3>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="table-wrapper max-h-96" tabindex="0" role="region" aria-labelledby="bulk-result">
      <table>
        <caption class="visually-hidden">등록 전 확인</caption>
        <thead><tr><th scope="col">번호</th><th scope="col">확인 결과</th><th scope="col">이름</th><th scope="col">이메일</th></tr></thead>
        <tbody>
          {#each rows as r, i (i)}
            <tr><td>{i + 1}</td>
              <td>{#if r.problem}<strong class="text-destructive">⚠ {r.problem} (제외)</strong>{:else}등록 가능{/if}</td>
              <th scope="row">{r.name || '-'}</th><td>{r.email || '-'}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if good.length}
      <Button class="mt-3" aria-disabled={busy} onclick={addMany}>{roleNames[many.role as 'evaluator' | 'admin']} {good.length}명 등록</Button>
    {/if}
  {/if}
</details>
