<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Button } from '../ui/button';
  import { when } from '../screen/time';
  import { call, cohortsWithMembers, explain, isOperator, roleNames, users as loadUsers, type Cohort, type Member, type User } from './api';
  import Devices from './Devices.svelte';
  import Dialog from './Dialog.svelte';
  import Problem from './Problem.svelte';
  import Register from './Register.svelte';
  import { announcer, startHere } from './ui.svelte';

  const operator = $derived(isOperator());
  let users = $state.raw<User[]>();
  let groups = $state.raw<(Cohort & { members: Member[] })[]>([]);
  let error = $state(''), busy = $state(false);
  let issued = $state.raw<{ name: string; code: string; expiresAt: number }>();
  let codeDialog = $state<Dialog>(), devices = $state<Devices>();
  let target = $state.raw<User>();
  let offDialog = $state<Dialog>();

  const groupsOf = (id: string) => groups.filter((c) => c.members.some((m) => m.id === id)).map((c) => c.name).join(', ') || '-';
  const load = async () => {
    [users, groups] = await Promise.all([loadUsers(), cohortsWithMembers()]);
  };
  onMount(() => void load().catch((e) => (error = explain(e))));

  async function setActive(user: User, active: boolean) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const changed = await call<User>('PATCH', `/users/${user.id}`, { active });
      users = users?.map((u) => (u.id === changed.id ? changed : u));
      announcer.say(`${changed.name} 계정을 ${changed.active ? '다시 활성화' : '비활성화'}했습니다.`);
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
  /** 비활성화만 확인받는다 */
  async function toggle(user: User) {
    if (!user.active) return setActive(user, true);
    target = user;
    await tick();
    offDialog?.show();
  }

  async function issue(user: User) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const made = await call<{ code: string; expiresAt: number }>('POST', `/users/${user.id}/login-code`);
      issued = { name: user.name, ...made };
      await tick();
      codeDialog?.show();
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>계정</h1>
<p class="m-0">계정 등록, 접속 코드 발급, 기기 로그아웃, 활성·비활성 변경은 <strong>운영자</strong>만 할 수 있습니다. 직접 가입은 없습니다.</p>
<Problem text={error} />

{#if operator && users}
  <span class="op-tag">운영자 전용</span>
  <Register registered={users} cohorts={groups} ondone={load} />
{/if}

{#if users}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="a-caption">
    <table>
      <caption id="a-caption">등록된 계정 {users.length}개</caption>
      <thead><tr><th scope="col">이름</th><th scope="col">이메일</th><th scope="col">역할</th><th scope="col">기수</th><th scope="col">상태</th>{#if operator}<th scope="col">관리</th>{/if}</tr></thead>
      <tbody>
        {#each users as u (u.id)}
          <tr>
            <th scope="row">{u.name}</th><td>{u.email}</td><td>{roleNames[u.role]}</td><td>{groupsOf(u.id)}</td><td>{u.active ? '사용 중' : '비활성'}</td>
            {#if operator}
              <td><div class="flex gap-2">
                {#if u.role !== 'operator' && u.active}<Button variant="outline" aria-disabled={busy} onclick={() => issue(u)}>접속 코드<span class="visually-hidden"> 발급: {u.name}</span></Button>{/if}
                <Button variant="outline" onclick={() => devices?.show(u)}>기기<span class="visually-hidden">: {u.name}</span></Button>
                <!-- 운영자 계정(본인 포함)은 서버에서만 바꾼다. 버튼 하나의 이름만 바꿔 초점이 남는다. -->
                {#if u.role !== 'operator'}<Button variant="outline" aria-disabled={busy} onclick={() => toggle(u)}>{u.active ? '비활성화' : '활성화'}<span class="visually-hidden">: {u.name}</span></Button>{/if}
              </div></td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}

{#if operator}
  <!-- 닫으면 코드를 화면에서 지운다 -->
  <Dialog bind:this={codeDialog} title="{issued?.name ?? ''} 접속 코드" onclose={() => (issued = undefined)}>
    <p class="text-center font-mono text-3xl font-bold tracking-widest">{issued?.code}</p>
    <p>메일을 받지 못할 때만 알려 주세요. 한 번만 쓸 수 있고 {issued ? when(issued.expiresAt) : ''}에 만료됩니다.</p>
    <form method="dialog" class="actions"><Button type="submit" autofocus>닫기</Button></form>
  </Dialog>
  <Devices bind:this={devices} />
  <Dialog bind:this={offDialog} title="{target?.name ?? ''} 계정을 비활성화할까요?">
    <p>비활성화하면 새로 로그인할 수 없습니다.</p>
    {#if target?.role === 'evaluator'}
      <p>이미 로그인한 휴대폰에서는 14일 동안, 비활성화 전에 써 둔 것만 보낼 수 있습니다.</p>
    {:else}
      <p>로그인 중인 기기에서도 바로 쓸 수 없게 됩니다.</p>
    {/if}
    <p>휴대폰의 내용은 지워지지 않으며, 언제든 다시 활성화할 수 있습니다.</p>
    <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && setActive(target!, false)}>
      <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
      <Button type="submit" value="ok" variant="destructive">비활성화</Button>
    </form>
  </Dialog>
{/if}
