<script>
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import { stages } from '$lib/data.js';
  import { drafts } from '$lib/inquiries.svelte.js';
  import { evaluations, threads, ui, announce, rating } from './data.svelte.js';
  const e = $derived(evaluations.find((x) => x.id === ui.selected));
  let reason = $state(''), confirmDialog, rejectDialog, undoDialog;
  let why = $state('');
  const noteKey = $derived(`${ui.role}:note-${e.id}`);
  // required는 공백만 적은 사유를 통과시킨다
  const notBlank = (event) => event.currentTarget.setCustomValidity(event.currentTarget.value.trim() ? '' : '사유를 적어 주세요.');

  function post(text, kind) { if (!threads[e.id]) threads[e.id] = []; threads[e.id].push({ by: ui.role, kind, text }); }
  function addNote(event) {
    event.preventDefault();
    const note = drafts.replies[noteKey]?.trim();
    if (!note) return;
    post(note, '보충 정보');
    drafts.replies[noteKey] = '';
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
  function undo(event) {
    if (event.submitter?.value !== 'ok') return;
    post(why.trim(), `${e.status} 해제`);
    e.status = '제출';
    why = '';
    announce('해제했습니다. 다시 검토할 수 있습니다.');
  }
</script>

<a href="#list" class="back"><Icon name="arrow-left" />평가 목록</a>
<Heading>평가 검토: {e.date} {e.who}</Heading>
<p class="m-0">{e.train} · {e.leg} · 서버 도착 {e.arrived} · 상태 <strong>{e.status}</strong></p>
{#if e.flags.length}
  <p class="rule with-icon m-0 font-bold"><Icon name="warning-triangle" />확인할 점: {e.flags.join(', ')}</p>
{/if}

<div class="grid items-start gap-8 lg:grid-cols-[3fr_2fr]">
  <section class="rule" aria-labelledby="original">
    <h2 id="original" class="mt-0">평가자 원본 <span class="text-sm font-normal">(수정할 수 없음)</span></h2>
    {#each stages as s}
      <h3>{s.name}</h3>
      <dl class="m-0">
        {#each s.fields ?? [] as f}
          <div class="flex flex-wrap justify-between gap-2 border-b border-[var(--silver)] py-1"><dt>{f.label}</dt><dd class="m-0 font-bold">{f.long ? '(예시 인상착의)' : '미상'}</dd></div>
        {/each}
        {#each s.items as item, i}
          <div class="flex flex-wrap justify-between gap-2 border-b border-[var(--silver)] py-1"><dt>{item}</dt><dd class="m-0 font-bold">{rating(e.ratings[`${s.id}-${i}`])}</dd></div>
        {/each}
      </dl>
    {/each}
    <h3>점검자 의견</h3>
    <p class="m-0">의견 없음</p>
  </section>

  <section class="rule flex flex-col gap-4" aria-labelledby="follow">
    <h2 id="follow" class="m-0">대화와 보충 정보</h2>
    <ol class="rows" role="list">
      {#each threads[e.id] ?? [] as t}
        <li class="py-3"><strong>{t.by ?? '관리자'} · {t.kind}</strong><br />{t.text}</li>
      {:else}
        <li class="py-3">아직 없습니다.</li>
      {/each}
    </ol>
    <form class="field" onsubmit={addNote}>
      <label for="note">보충 정보 또는 질문</label>
      <Textarea id="note" name="note" rows={3} required bind:value={drafts.replies[noteKey]} />
      <Button type="submit" variant="outline">추가</Button>
    </form>
    {#if e.status === '제출'}
      <Button size="lg" onclick={() => confirmDialog.showModal()}><Icon name="check-circle" />확정</Button>
      <Button size="lg" variant="destructive" onclick={() => rejectDialog.showModal()}><Icon name="xmark" />불인정</Button>
    {:else}
      <p class="m-0">{e.status} 처리되어 평가자는 수정할 수 없습니다.{ui.role === '운영자' ? '' : ' 해제는 운영자만 할 수 있습니다.'}</p>
      {#if ui.role === '운영자'}
        <span class="op-tag">운영자 전용</span>
        <Button size="lg" variant="outline" onclick={() => undoDialog.showModal()}>{e.status} 해제</Button>
      {/if}
    {/if}
  </section>
</div>

<dialog bind:this={confirmDialog} aria-labelledby="ok-title" class="sheet wide">
  <h1 id="ok-title">이 평가를 확정할까요?</h1>
  <p>확정하면 평가자는 수정하거나 삭제할 수 없습니다.</p>
  <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2" onsubmit={confirm}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">확정</Button>
  </form>
</dialog>

<dialog bind:this={rejectDialog} aria-labelledby="no-title" class="sheet wide">
  <h1 id="no-title">불인정 처리</h1>
  <form method="dialog" class="field" onsubmit={reject}>
    <label for="reason">사유 (필수, 평가자에게 보입니다)</label>
    <Textarea id="reason" name="reason" rows={3} required autofocus bind:value={reason} oninput={notBlank} />
    <div class="mt-2 flex flex-wrap justify-end gap-2">
      <Button type="submit" value="cancel" variant="outline" formnovalidate>취소</Button>
      <Button type="submit" value="ok" variant="destructive">불인정</Button>
    </div>
  </form>
</dialog>

<dialog bind:this={undoDialog} aria-labelledby="undo-title" class="sheet wide">
  <h1 id="undo-title">{e.status} 해제</h1>
  <p>다시 제출 상태가 되고 해제 기록이 남습니다.</p>
  <form method="dialog" class="field" onsubmit={undo}>
    <label for="why">해제 사유 (필수)</label>
    <Textarea id="why" name="why" rows={3} required autofocus bind:value={why} oninput={notBlank} />
    <div class="mt-2 flex flex-wrap justify-end gap-2">
      <Button type="submit" value="cancel" variant="outline" formnovalidate>취소</Button>
      <Button type="submit" value="ok">해제</Button>
    </div>
  </form>
</dialog>
