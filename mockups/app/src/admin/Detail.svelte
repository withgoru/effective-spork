<script>
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import { stages } from '$lib/data.js';
  import { evaluations, threads, ui, announce } from './data.svelte.js';
  const e = $derived(evaluations.find((x) => x.id === ui.selected));
  let note = $state(''), reason = $state(''), confirmDialog, rejectDialog;
  const sample = (i, low) => (i < low ? '미흡' : '우수');

  function post(text, kind) { if (!threads[e.id]) threads[e.id] = []; threads[e.id].push({ kind, text }); }
  function addNote(event) {
    event.preventDefault();
    if (!note.trim()) return;
    post(note.trim(), '보충 정보');
    note = '';
    announce('보충 정보를 추가했습니다.');
  }
  function confirm(event) {
    if (event.submitter?.value !== 'ok') return;
    e.status = '확정';
    announce('확정했습니다.');
  }
  function reject(event) {
    if (event.submitter?.value !== 'ok') return;
    e.status = '불인정';
    post(reason.trim(), '불인정 사유');
    reason = '';
    announce('불인정 처리했습니다.');
  }
</script>

<a href="#list" class="inline-flex min-h-12 items-center gap-2"><Icon name="arrow-left" />평가 목록</a>
<Heading>평가 검토: {e.date} {e.who}</Heading>
<p class="m-0">{e.train} · {e.leg} · 서버 도착 {e.arrived} · 상태 <strong>{e.status}</strong></p>
{#if e.flags.length}
  <p class="panel m-0 flex gap-2 font-bold"><Icon name="warning-triangle" />확인할 점: {e.flags.join(', ')}</p>
{/if}

<div class="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
  <section class="panel" aria-labelledby="original">
    <h2 id="original" class="mt-0">평가자 원본 <span class="text-sm font-normal">(수정할 수 없음)</span></h2>
    {#each stages as s, si}
      <h3>{s.name}</h3>
      <dl class="m-0">
        {#each s.fields ?? [] as f}
          <div class="flex flex-wrap justify-between gap-2 border-b border-[var(--silver)] py-1"><dt>{f.label}</dt><dd class="m-0 font-bold">{f.long ? '(예시 인상착의)' : '미상'}</dd></div>
        {/each}
        {#each s.items as item, i}
          <div class="flex flex-wrap justify-between gap-2 border-b border-[var(--silver)] py-1"><dt>{item}</dt><dd class="m-0 font-bold">{sample(i, si === 1 ? e.low : 0)}</dd></div>
        {/each}
      </dl>
    {/each}
    <h3>점검자 의견</h3>
    <p class="m-0">의견 없음</p>
  </section>

  <section class="panel flex flex-col gap-4" aria-labelledby="follow">
    <h2 id="follow" class="m-0">대화와 보충 정보</h2>
    <ol class="m-0 flex list-none flex-col gap-2 p-0" role="list">
      {#each threads[e.id] ?? [] as t}
        <li class="rounded-lg border border-border p-3"><strong>관리자 · {t.kind}</strong><br />{t.text}</li>
      {:else}
        <li>아직 없습니다.</li>
      {/each}
    </ol>
    <form class="field" onsubmit={addNote}>
      <label for="note">보충 정보 또는 질문</label>
      <Textarea id="note" name="note" rows={3} required bind:value={note} />
      <Button type="submit" variant="outline">추가</Button>
    </form>
    {#if e.status === '제출'}
      <Button size="lg" onclick={() => confirmDialog.showModal()}><Icon name="check-circle" />확정</Button>
      <Button size="lg" variant="destructive" onclick={() => rejectDialog.showModal()}><Icon name="xmark" />불인정</Button>
    {:else}
      <p class="m-0">{e.status} 처리되어 평가자는 수정할 수 없습니다. 해제는 운영자만 할 수 있습니다.</p>
    {/if}
  </section>
</div>

<dialog bind:this={confirmDialog} aria-labelledby="ok-title" class="panel m-auto w-[min(30rem,calc(100%-2rem))] text-foreground">
  <h1 id="ok-title" class="mt-0">이 평가를 확정할까요?</h1>
  <p>확정하면 평가자는 수정하거나 삭제할 수 없습니다.</p>
  <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2" onsubmit={confirm}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">확정</Button>
  </form>
</dialog>

<dialog bind:this={rejectDialog} aria-labelledby="no-title" class="panel m-auto w-[min(30rem,calc(100%-2rem))] text-foreground">
  <h1 id="no-title" class="mt-0">불인정 처리</h1>
  <form method="dialog" class="field" onsubmit={reject}>
    <label for="reason">사유 (필수, 평가자에게 보입니다)</label>
    <Textarea id="reason" name="reason" rows={3} required autofocus bind:value={reason} />
    <div class="mt-2 flex flex-wrap justify-end gap-2">
      <Button type="submit" value="cancel" variant="outline" formnovalidate>취소</Button>
      <Button type="submit" value="ok" variant="destructive">불인정</Button>
    </div>
  </form>
</dialog>
