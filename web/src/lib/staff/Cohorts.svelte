<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Button } from '../ui/button';
  import { clearValidation } from '../ui/control';
  import { Input } from '../ui/input';
  import { NativeSelect } from '../ui/native-select';
  import { when } from '../screen/time';
  import { ApiError, call, cohortNames, cohortsWithMembers, explain, isOperator, users, type Cohort, type Member, type Unresolved, type User } from './api';
  import { ConfirmDialog, Dialog } from '../ui/dialog';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  type Group = Cohort & { members: Member[] };
  const operator = $derived(isOperator());
  let groups = $state.raw<Group[]>();
  let everyone = $state.raw<User[]>([]);
  let error = $state(''), busy = $state(false);
  let name = $state('');
  let picked = $state<Record<string, string>>({});
  let target = $state.raw<Group>();
  let open = $state.raw<Unresolved[]>([]);
  let leaving = $state.raw<{ cohort: Group; member: Member }>();
  let endDialog = $state<Dialog>(), removeDialog = $state<ConfirmDialog>();

  const load = async () => {
    const [g, u] = await Promise.all([cohortsWithMembers(), users()]);
    [groups, everyone] = [g.reverse(), u];
  };
  onMount(() => void load().catch((e) => (error = explain(e))));

  async function act(task: () => Promise<unknown>, done: string) {
    if (busy) return false;
    busy = true;
    error = '';
    try {
      await task();
      await load();
      announcer.say(done);
      return true;
    } catch (e) {
      error = explain(e);
      return false;
    } finally {
      busy = false;
    }
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const wanted = name.trim();
    if (!wanted) return;
    if (groups?.some((c) => c.name === wanted)) return void (error = '같은 이름의 기수가 있습니다.');
    if (await act(() => call('POST', '/cohorts', { name: wanted }), `${wanted} 기수를 만들었습니다.`)) {
      name = '';
      await tick();
      clearValidation(form);
    }
  }
  function add(event: SubmitEvent, cohort: Group) {
    event.preventDefault();
    const id = picked[cohort.id];
    if (!id) return;
    void act(() => call('POST', `/cohorts/${cohort.id}/members`, { userIds: [id] }), '구성원을 넣었습니다.').then((ok) => ok && (picked[cohort.id] = ''));
  }
  async function askRemove(cohort: Group, member: Member) {
    leaving = { cohort, member };
    await tick();
    removeDialog?.show();
  }
  /** 종료 전에 미해결 건을 읽어 창에 보여준다 */
  async function askEnd(cohort: Group) {
    error = '';
    try {
      open = (await call<{ members: Unresolved[] }>('GET', `/cohorts/${cohort.id}/unresolved`)).members;
      target = cohort;
      await tick();
      endDialog?.show();
    } catch (e) {
      error = explain(e);
    }
  }
  async function end(force: boolean) {
    const cohort = target!;
    let fresh: Unresolved[] | undefined;
    await act(async () => {
      try {
        await call('POST', `/cohorts/${cohort.id}/end`, { force });
      } catch (e) {
        if (e instanceof ApiError && e.code === 'unresolved_evaluations') fresh = e.detail.members as Unresolved[];
        throw e;
      }
    }, `${cohort.name} 활동을 종료했습니다.`);
    // 창을 읽은 뒤에 새로 생긴 건이 있으면 다시 묻는다
    if (fresh) {
      open = fresh;
      await tick();
      endDialog?.show();
    }
  }
  const value = (e: SubmitEvent) => (e.submitter as HTMLButtonElement).value;
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>기수</h1>
<Problem text={error} />

<form class="rule flex flex-col gap-3" aria-label="새 기수 만들기" onsubmit={create}>
  <h2 class="m-0 text-lg">새 기수 만들기</h2>
  <div class="field"><label for="c-name">이름 (필수)</label><Input id="c-name" required maxlength={100} autocomplete="off" value={name} oninput={(e) => (name = e.currentTarget.value)} /></div>
  <Button type="submit" class="self-start" aria-disabled={busy}>만들기</Button>
</form>

{#if groups}
  <ul class="m-0 list-none p-0" role="list">
    {#each groups as c (c.id)}
      {const free = $derived(everyone.filter((u) => u.role === 'evaluator' && u.active && !c.members.some((m) => m.id === u.id)))}
      <li class="rule pb-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="m-0 text-lg">{c.name} <span class="text-base font-normal">· {cohortNames[c.status]}{c.forced ? ' (강제 보관)' : ''}</span></h2>
            <p class="m-0">구성원 {c.members.length}명{c.endedAt ? ` · ${when(c.endedAt)} 종료` : ''}</p>
          </div>
          {#if c.status === 'running'}<Button variant="destructive" aria-disabled={busy} onclick={() => askEnd(c)}>활동 종료<span class="visually-hidden">: {c.name}</span></Button>
          {:else if c.status === 'preparing'}<Button aria-disabled={busy} onclick={() => act(() => call('POST', `/cohorts/${c.id}/start`), `${c.name} 운영을 시작했습니다.`)}>운영 시작<span class="visually-hidden">: {c.name}</span></Button>{/if}
        </div>
        <details>
          <summary>구성원<span class="visually-hidden">: {c.name}</span></summary>
          <ul class="m-0 list-none p-0" role="list">
            {#each c.members as m (m.id)}
              <li class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--silver)] py-2">
                <span class="min-w-0"><strong>{m.name}</strong> <span class="break-all">{m.email}</span>{m.active ? '' : ' · 비활성'}</span>
                {#if c.status !== 'ended'}<Button variant="outline" aria-disabled={busy} onclick={() => askRemove(c, m)}>빼기<span class="visually-hidden">: {m.name}</span></Button>{/if}
              </li>
            {:else}
              <li class="py-2">아직 없습니다.</li>
            {/each}
          </ul>
          {#if c.status !== 'ended' && free.length}
            <form class="mt-3 flex flex-wrap items-end gap-2" onsubmit={(e) => add(e, c)}>
              <div class="field grow"><label for="add-{c.id}">넣을 평가자</label>
                <NativeSelect id="add-{c.id}" value={picked[c.id] ?? ''} onchange={(e) => (picked[c.id] = e.currentTarget.value)}>
                  <option value="">골라 주세요</option>{#each free as u (u.id)}<option value={u.id}>{u.name} ({u.email})</option>{/each}
                </NativeSelect></div>
              <Button type="submit" variant="outline" aria-disabled={busy}>넣기</Button>
            </form>
          {/if}
        </details>
      </li>
    {:else}
      <li>아직 기수가 없습니다.</li>
    {/each}
  </ul>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}

<ConfirmDialog bind:this={removeDialog} title="{leaving?.member.name} 님을 {leaving?.cohort.name}에서 뺄까요?" confirmLabel="빼기" variant="destructive"
  onconfirm={() => act(() => call('DELETE', `/cohorts/${leaving!.cohort.id}/members/${leaving!.member.id}`), '구성원에서 뺐습니다.')}>
  <p>계정은 그대로이며 다시 넣을 수 있습니다. 빼면 이 사람의 미해결 평가는 이 기수의 종료 경고에서 빠집니다.</p>
</ConfirmDialog>

<Dialog bind:this={endDialog} wide title={open.length ? `${target?.name}에 끝나지 않은 평가가 있습니다` : `${target?.name} 활동을 종료할까요?`}>
  {#if open.length}
    <ul class="pl-5">
      {#each open as u (u.userId)}
        <li><strong>{u.name}</strong>: {[u.submitted ? `확정·불인정하지 않은 평가 ${u.submitted}건` : '', u.hasDraft ? '작성 중인 평가 있음(내용은 볼 수 없음)' : ''].filter(Boolean).join(', ')}{u.lastSeenAt ? ` · 마지막 접속 ${when(u.lastSeenAt)}` : ''}</li>
      {/each}
    </ul>
    {#if operator}<p><span class="op-tag">운영자 전용</span> 강제 보관하면 남은 평가를 그대로 두고 종료합니다.</p>
    {:else}<p>모두 정리하거나 운영자에게 강제 보관을 요청하세요.</p>{/if}
    <p class="text-muted-foreground">한 번도 전송되지 않은 내용은 서버에서 알 수 없습니다.</p>
  {/if}
  {#if !open.length || operator}<p>종료하면 다른 진행 중인 기수가 없는 평가자 계정은 비활성화됩니다. 결과는 지우지 않으며, 종료는 되돌릴 수 없습니다.</p>{/if}
  <form method="dialog" class="actions" onsubmit={(e) => value(e) !== 'cancel' && end(value(e) === 'force')}>
    <Button type="submit" value="cancel" variant="outline" autofocus>닫기</Button>
    {#if !open.length}
      <Button type="submit" value="ok" variant="destructive">종료</Button>
    {:else}
      <Button href="#list" variant="outline" onclick={() => endDialog?.close()}>평가 목록 보기</Button>
      {#if operator}<Button type="submit" value="force" variant="destructive">강제 보관 (운영자)</Button>{/if}
    {/if}
  </form>
</Dialog>
