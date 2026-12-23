<script>
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import { cohorts, accounts, drafts } from './members.svelte.js';
  import { evaluations, ui, announce } from './data.svelte.js';
  let target = $state(null), error = $state(''), dialog, endInput = $state(null);

  const submitted = $derived(target ? evaluations.filter((e) => e.term === target.name && e.status === '제출').length : 0);
  const writing = $derived(target?.name === '제8기' ? drafts : []);
  const members = (name) => accounts.filter((a) => a.cohort === name).length;

  async function create(event) {
    event.preventDefault();
    const form = event.target, data = Object.fromEntries(new FormData(form));
    error = cohorts.some((c) => c.name === data.name.trim()) ? '같은 이름의 기수가 있습니다.' : data.end < data.start ? '종료일이 시작일보다 빠릅니다.' : '';
    if (error) { await tick(); return endInput.focus(); }
    cohorts.unshift({ name: data.name.trim(), start: data.start, end: data.end, status: '준비' });
    form.reset();
    announce(`${data.name}를 만들고 ${data.copy} 설문을 복사했습니다. (시안)`);
  }
  async function askEnd(cohort) { target = cohort; await tick(); dialog.showModal(); }
  function end(event) {
    if (event.submitter?.value !== 'ok') return;
    target.status = '종료';
    for (const a of accounts) if (a.cohort === target.name) a.active = false;
    announce(`${target.name} 활동을 종료했습니다. (시안)`);
  }
  function start(cohort) { cohort.status = '운영'; announce(`${cohort.name} 운영을 시작했습니다. (시안)`); }
  function review() { ui.term = target.name; ui.status = ''; dialog.close(); location.hash = 'list'; }
</script>

<Heading>기수</Heading>
<ul class="rows" role="list">
  {#each cohorts as c (c.name)}
    <li class="flex flex-wrap items-center justify-between gap-2 py-3">
      <div>
        <h2 class="m-0 text-lg">{c.name} <span class="text-base font-normal">· {c.status}</span></h2>
        <p class="m-0">{c.start} ~ {c.end} · 평가자 {c.status === '종료' ? '(비활성)' : `${members(c.name)}명`}</p>
      </div>
      {#if c.status === '운영'}<Button variant="destructive" onclick={() => askEnd(c)}>활동 종료<span class="visually-hidden">: {c.name}</span></Button>
      {:else if c.status === '준비'}<Button onclick={() => start(c)}>운영 시작<span class="visually-hidden">: {c.name}</span></Button>{/if}
    </li>
  {/each}
</ul>

<form class="rule flex flex-col gap-3" aria-label="새 기수 만들기" onsubmit={create} oninput={() => (error = '')}>
  <h2 class="m-0 text-lg">새 기수 만들기</h2>
  <div class="fields">
    <div class="field"><label for="c-name">이름 (필수)</label><Input id="c-name" data-draft name="name" required pattern=".*\S.*" autocomplete="off" /></div>
    <div class="field"><label for="c-start">시작일 (필수)</label><Input id="c-start" name="start" type="date" required /></div>
    <div class="field"><label for="c-end">종료일 (필수)</label><Input id="c-end" name="end" type="date" required bind:ref={endInput} aria-describedby={error ? 'c-error' : undefined} /></div>
    <div class="field"><label for="c-copy">설문 복사해 올 기수</label><NativeSelect id="c-copy" name="copy">{#each cohorts as c}<option>{c.name}</option>{/each}</NativeSelect></div>
  </div>
  {#if error}<p id="c-error" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>{/if}
  <Button type="submit" class="self-start">만들기</Button>
</form>

<dialog bind:this={dialog} aria-labelledby="end-title" class="sheet wide">
  {#if submitted || writing.length}
    <h1 id="end-title">{target?.name}는 아직 종료할 수 없습니다</h1>
    <ul class="pl-5">
      {#if submitted}<li>확정·불인정하지 않은 평가 <strong>{submitted}건</strong></li>{/if}
      {#if writing.length}<li>작성 중인 평가가 있는 평가자: <strong>{writing.join(', ')}</strong> (내용은 볼 수 없습니다)</li>{/if}
    </ul>
    {#if ui.role === '운영자'}<p>모두 정리하거나 강제 보관하세요. <span class="op-tag">운영자 전용</span></p>
    {:else}<p>모두 정리하거나 운영자에게 강제 보관을 요청하세요.</p>{/if}
    <p class="text-muted-foreground">한 번도 전송되지 않은 내용은 서버에서 알 수 없습니다.</p>
  {:else}
    <h1 id="end-title">{target?.name} 활동을 종료할까요?</h1>
    <p>결과를 보관하고 평가자 계정을 비활성화합니다.</p>
  {/if}
  <form method="dialog" class="flex flex-wrap justify-end gap-2" onsubmit={end}>
    <Button type="submit" value="cancel" variant="outline" autofocus>닫기</Button>
    {#if submitted || writing.length}
      {#if submitted}<Button variant="outline" onclick={review}>평가 목록 보기</Button>{/if}
      {#if ui.role === '운영자'}<Button type="submit" value="ok" variant="destructive">강제 보관 (운영자)</Button>{/if}
    {:else}
      <Button type="submit" value="ok" variant="destructive">종료</Button>
    {/if}
  </form>
</dialog>
