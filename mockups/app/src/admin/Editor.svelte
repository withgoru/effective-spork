<script>
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import QuestionCard from './QuestionCard.svelte';
  import Preview from './Preview.svelte';
  import { surveys, editor, types, q } from './surveys.svelte.js';
  import { announce, terms } from './data.svelte.js';

  const survey = $derived(surveys.find((s) => s.id === editor.id) ?? surveys[0]);
  let openId = $state(''), removing = $state(null), previewing = $state(false);
  let removeDialog, previewDialog, deployDialog;
  const changed = () => (editor.dirty = true);
  const focus = async (id) => { await tick(); document.getElementById(id)?.focus(); };

  function add(event, section) {
    event.preventDefault();
    const item = q(new FormData(event.target).get('type'), '');
    section.questions.push(item);
    openId = item.uid;
    changed();
    focus(`label-${item.uid}`);
  }
  function move(section, i, step) {
    const [item] = section.questions.splice(i, 1);
    section.questions.splice(i + step, 0, item);
    changed();
    announce(`${item.label || '문항'}을 ${i + step + 1}번째로 옮겼습니다.`);
    // 옮긴 문항의 버튼에 초점을 돌려준다. 끝에 닿으면 반대 버튼으로.
    const end = i + step === 0 ? 'down' : i + step === section.questions.length - 1 ? 'up' : step < 0 ? 'up' : 'down';
    focus(`${end}-${item.uid}`);
  }
  function copy(section, i) {
    const source = section.questions[i];
    const item = { ...q(source.type, `${source.label} (복사본)`), required: source.required, options: source.options };
    section.questions.splice(i + 1, 0, item);
    changed();
    announce('문항을 복제했습니다.');
    focus(`edit-${item.uid}`);
  }
  async function askRemove(section, i) { removing = { section, i, label: section.questions[i].label }; await tick(); removeDialog.showModal(); }
  function remove(event) {
    if (event.submitter?.value !== 'ok') return;
    removing.section.questions.splice(removing.i, 1);
    changed();
    announce('문항을 삭제했습니다.');
    setTimeout(() => document.getElementById('editor-title')?.focus(), 0);
  }
  function save(event) {
    event.preventDefault();
    editor.dirty = false;
    announce('저장했습니다. (시안)');
  }
  function deploy(event) {
    if (event.submitter?.value !== 'ok') return;
    survey.deployed = true;
    editor.dirty = false;
    openId = '';
    announce('배포했습니다. (시안)');
  }
  function newVersion() { survey.version += 1; survey.deployed = false; announce(`버전 ${survey.version}을 만들었습니다.`); }
  async function preview() { previewing = true; await tick(); previewDialog.showModal(); }
</script>

<!-- 저장하지 않은 내용이 있으면 창을 닫을 때 경고 -->
<svelte:window onbeforeunload={(e) => { if (editor.dirty) e.preventDefault(); }} />

<a href="#surveys" class="inline-flex min-h-12 items-center gap-2"><Icon name="arrow-left" />설문 목록</a>
<Heading>설문 {survey.deployed ? '보기' : '편집'}</Heading>

{#if survey.deployed}
  <div class="panel flex flex-wrap items-center justify-between gap-2">
    <p class="m-0 flex gap-2 font-bold"><Icon name="info-circle" />배포한 버전은 고칠 수 없습니다. 작성 중인 평가는 이 버전을 그대로 씁니다.</p>
    <Button onclick={newVersion}>새 버전 만들기</Button>
  </div>
{/if}

<form class="panel fields" aria-label="설문 정보" onsubmit={save} oninput={changed}>
  <div class="field"><label for="editor-title">설문 제목 (필수)</label><Input id="editor-title" required bind:value={survey.title} disabled={survey.deployed} /></div>
  <div class="field"><label for="editor-term">기수</label><select class="control" id="editor-term" bind:value={survey.term} disabled={survey.deployed}>{#each terms as t}<option>{t}</option>{/each}</select></div>
  <p class="m-0">{survey.kind} · 버전 {survey.version}</p>
  {#if survey.kind === '일반 설문'}
    <label class="choice"><input type="checkbox" bind:checked={survey.anonymous} disabled={survey.deployed} />익명 응답 (배포 후 바꿀 수 없음)</label>
  {/if}
</form>

<div class="flex flex-wrap items-center gap-2">
  <Button variant="outline" onclick={preview}>휴대폰 미리보기</Button>
  {#if !survey.deployed}
    <Button variant="outline" onclick={save}>저장</Button>
    <Button onclick={() => deployDialog.showModal()} disabled={survey.sections.some((s) => s.questions.some((x) => !x.label.trim()))}>배포</Button>
    <span class="text-muted-foreground">{editor.dirty ? '저장하지 않은 변경이 있습니다.' : '변경 없음'}</span>
  {/if}
</div>

{#each survey.sections as section, si (survey.id + section.name)}
  <section aria-labelledby="sec-{si}" class="flex flex-col gap-3" oninput={changed} onchange={changed}>
    <h2 id="sec-{si}" class="m-0">{section.name}</h2>
    {#if section.locked}
      <p class="panel m-0">영수증에서 읽는 고정 항목입니다(이용일자, 구간, 열차, 승차권 번호). 편집할 수 없습니다.</p>
    {:else}
      <ol class="m-0 flex list-none flex-col gap-3 p-0" role="list">
        {#each section.questions as question, i (question.uid)}
          <QuestionCard {question} index={i} total={section.questions.length} readonly={survey.deployed} open={openId === question.uid}
            ontoggle={() => (openId = openId === question.uid ? '' : question.uid)}
            onmove={(step) => move(section, i, step)} oncopy={() => copy(section, i)} onremove={() => askRemove(section, i)} />
        {:else}
          <li>문항이 없습니다.</li>
        {/each}
      </ol>
      {#if !survey.deployed}
        <form class="flex flex-wrap items-end gap-2" onsubmit={(e) => add(e, section)} oninput={(e) => e.stopPropagation()} onchange={(e) => e.stopPropagation()}>
          <div class="field"><label for="add-{si}">{section.name}에 추가할 유형</label>
            <select class="control" id="add-{si}" name="type">{#each Object.entries(types) as [v, label]}<option value={v}>{label}</option>{/each}</select></div>
          <Button type="submit" variant="outline">문항 추가</Button>
        </form>
      {/if}
    {/if}
  </section>
{/each}

<dialog bind:this={removeDialog} aria-labelledby="rm-title" class="panel m-auto w-[min(30rem,calc(100%-2rem))] text-foreground">
  <h1 id="rm-title" class="mt-0">"{removing?.label || '제목 없는 문항'}" 문항을 삭제할까요?</h1>
  <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2" onsubmit={remove}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">삭제</Button>
  </form>
</dialog>

<dialog bind:this={deployDialog} aria-labelledby="dp-title" class="panel m-auto w-[min(30rem,calc(100%-2rem))] text-foreground">
  <h1 id="dp-title" class="mt-0">{survey.term}에 배포할까요?</h1>
  <p>배포하면 이 버전은 고칠 수 없습니다.</p>
  <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2" onsubmit={deploy}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">배포</Button>
  </form>
</dialog>

<dialog bind:this={previewDialog} aria-labelledby="pv-title" closedby="any" onclose={() => (previewing = false)} class="m-auto w-[min(390px,calc(100%-1rem))] max-h-[90dvh] rounded-2xl border-4 border-border bg-[var(--page)] p-4 text-foreground">
  <h1 id="pv-title" class="mt-0">{survey.title}</h1>
  <form method="dialog"><Button type="submit" variant="outline" autofocus><Icon name="xmark" />미리보기 닫기</Button></form>
  {#if previewing}<Preview sections={survey.sections} />{/if}
</dialog>
