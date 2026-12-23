<script>
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Label } from '$lib/components/ui/label';
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import QuestionCard from './QuestionCard.svelte';
  import QuestionView from './QuestionView.svelte';
  import Preview from './Preview.svelte';
  import Tabs from './Tabs.svelte';
  import { flip, startDrag } from './reorder.js';
  import { surveys, editor, q, sec } from './surveys.svelte.js';
  import { announce, terms } from './data.svelte.js';

  const survey = $derived(surveys.find((s) => s.id === editor.id) ?? surveys[0]);
  let picked = $state('');
  const active = $derived((survey.sections.find((s) => s.uid === picked) ?? survey.sections.find((s) => !s.locked)).uid);
  const general = $derived(survey.kind === '일반 설문');
  function addTab() {
    const tab = sec(`탭 ${survey.sections.length + 1}`);
    survey.sections.push(tab);
    picked = tab.uid;
    changed();
    focus(`name-${tab.uid}`);
  }
  function removeTab(uid) {
    const i = survey.sections.findIndex((s) => s.uid === uid);
    survey.sections.splice(i, 1);
    picked = survey.sections[Math.max(0, i - 1)].uid;
    changed();
    announce('탭을 삭제했습니다.');
    focus(`tab-${picked}`);
  }
  let openId = $state(''), removed = $state(null), previewing = $state(false);
  let previewDialog, deployDialog;
  const changed = () => (editor.dirty = true);
  const focus = async (id) => { await tick(); document.getElementById(id)?.focus(); };
  const nameOf = (x) => x.title.trim() || (x.type === 'info' ? x.description.trim().slice(0, 20) || '텍스트 블록' : '제목 없는 질문');

  function select(question) { openId = question.uid; focus(`title-${question.uid}`); }
  function add(section, type = 'single') {
    // 선택한 문항이 이 섹션에 있으면 바로 아래에, 아니면 끝에 넣는다
    const at = section.questions.findIndex((x) => x.uid === openId);
    const item = q(type, '');
    section.questions.splice(at === -1 ? section.questions.length : at + 1, 0, item);
    changed();
    select(item);
  }
  async function reorder(section, from, to, focusId) {
    const list = document.getElementById(`list-${section.uid}`);
    const item = section.questions[from];
    await flip(list, () => { section.questions.splice(from, 1); section.questions.splice(to, 0, item); }, tick);
    changed();
    announce(`${nameOf(item)}, ${to + 1}번째로 옮겼습니다.`);
    document.getElementById(focusId)?.focus();
  }
  function step(section, i, by) {
    const uid = section.questions[i].uid;
    const end = i + by === 0 ? 'down' : i + by === section.questions.length - 1 ? 'up' : by < 0 ? 'up' : 'down';
    reorder(section, i, i + by, `${end}-${uid}`);
  }
  function handleKey(event, section, i) {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    if (section.questions[i + by]) reorder(section, i, i + by, `handle-${section.questions[i].uid}`);
  }
  function copy(section, i) {
    const source = $state.snapshot(section.questions[i]);
    const { uid, ...rest } = source;
    const item = q(source.type, source.title, rest);
    section.questions.splice(i + 1, 0, item);
    changed();
    announce('질문을 복제했습니다.');
    select(item);
  }
  function remove(section, i) {
    const [item] = section.questions.splice(i, 1);
    removed = { section: section.uid, i, item, survey: survey.id };
    openId = '';
    changed();
    announce('질문을 삭제했습니다. 되돌릴 수 있습니다.');
    focus('undo');
  }
  function undo(section) {
    const { i, item } = removed;
    section.questions.splice(i, 0, item);
    removed = null;
    select(item);
  }
  function save() { editor.dirty = false; announce('저장했습니다. (시안)'); }
  function askDeploy() {
    const isEmpty = (x) => !x.title.trim() && !(x.type === 'info' && x.description.trim());
    const tab = survey.sections.find((s) => s.questions.some(isEmpty));
    if (tab) { picked = tab.uid; announce('비어 있는 질문이나 텍스트 블록이 있어 배포할 수 없습니다.'); return select(tab.questions.find(isEmpty)); }
    deployDialog.showModal();
  }
  function deploy(event) {
    if (event.submitter?.value !== 'ok') return;
    survey.deployed = true;
    editor.dirty = false;
    openId = '';
    removed = null;
    announce('배포했습니다. (시안)');
  }
  function newVersion() { survey.version += 1; survey.deployed = false; announce(`버전 ${survey.version}을 만들었습니다.`); }
  async function preview() { previewing = true; await tick(); previewDialog.showModal(); }
</script>

<!-- 저장하지 않은 내용이 있으면 창을 닫을 때 경고 -->
<svelte:window onbeforeunload={(e) => { if (editor.dirty) e.preventDefault(); }} />

<div class="editor">
  <a href="#surveys" class="back"><Icon name="arrow-left" />설문 목록</a>
  <Heading>설문 {survey.deployed ? '보기' : '편집'}</Heading>

  <div class="toolbar">
    <Button variant="outline" onclick={preview}>휴대폰 미리보기</Button>
    {#if survey.deployed}
      <Button onclick={newVersion}>새 버전 만들기</Button>
    {:else}
      <Button variant="outline" onclick={save}>저장</Button>
      <Button onclick={askDeploy}>배포</Button>
      <span class="text-muted-foreground">{editor.dirty ? '저장 안 됨' : ''}</span>
    {/if}
  </div>
  {#if survey.deployed}
    <p class="rule with-icon m-0 font-bold"><Icon name="info-circle" />배포한 버전은 고칠 수 없습니다. 작성 중인 평가는 이 버전을 그대로 씁니다.</p>
  {/if}

  <fieldset class="rule m-0 flex min-w-0 flex-col gap-3 border-x-0 border-b-0" disabled={survey.deployed} oninput={changed} onchange={changed}>
    <legend class="visually-hidden">설문 정보</legend>
    <Input class="underline-input text-2xl font-bold" aria-label="설문 제목" bind:value={survey.title} placeholder="설문 제목" />
    <Textarea class="underline-input" aria-label="설문 설명" rows={2} bind:value={survey.description} placeholder="설문 설명" />
    <div class="flex flex-wrap items-center gap-3">
      <label class="flex items-center gap-2 whitespace-nowrap">기수<NativeSelect bind:value={survey.term}>{#each terms as t}<option>{t}</option>{/each}</NativeSelect></label>
      <span>{survey.kind} · 버전 {survey.version}</span>
      {#if survey.kind === '일반 설문'}<div class="check-row"><Checkbox id="anonymous" bind:checked={survey.anonymous} onCheckedChange={changed} /><Label for="anonymous">익명 응답 (배포 후 바꿀 수 없음)</Label></div>{/if}
    </div>
  </fieldset>

  <div class="flex items-end gap-2">
    <div class="min-w-0 grow"><Tabs tabs={survey.sections} {active} onselect={(uid) => (picked = uid)} label="평가 페이지" /></div>
    {#if general && !survey.deployed}<Button variant="outline" onclick={addTab}><Icon name="plus" />탭 추가</Button>{/if}
  </div>

  <div>
  {#each survey.sections as section, si (survey.id + section.uid)}
    <div role="tabpanel" id="panel-{section.uid}" aria-labelledby="tab-{section.uid}" hidden={section.uid === active ? undefined : 'until-found'} onbeforematch={() => (picked = section.uid)}>
    <div class="flex flex-col gap-3">
      <h2 class="visually-hidden">{section.name || `탭 ${si + 1}`}</h2>
      <div class="flex flex-wrap items-end gap-2">
        <div class="field grow"><label for="name-{section.uid}">탭 이름</label>
          <Input class="font-bold" id="name-{section.uid}" bind:value={section.name} oninput={changed} disabled={survey.deployed} placeholder="탭 {si + 1}" autocomplete="off" /></div>
        {#if general && !survey.deployed && survey.sections.length > 1 && !section.questions.length}
          <Button variant="outline" onclick={() => removeTab(section.uid)}><Icon name="trash" />이 탭 삭제</Button>
        {/if}
      </div>
      {#if section.locked}
        <div class="rule">
          <p class="mt-0 text-muted-foreground">영수증에서 읽는 고정 항목이라 편집할 수 없습니다.</p>
          <dl class="fields m-0">
            {#each [['이용일자', '2026-11-14'], ['구간', '서울 → 부산'], ['열차', 'KTX 101'], ['승차권 번호', '00000-0000-00000-00']] as [k, v]}<div><dt class="font-bold">{k}</dt><dd class="m-0">{v}</dd></div>{/each}
          </dl>
        </div>
      {:else}
        <ol class="cards" role="list" id="list-{section.uid}">
          {#each section.questions as question, i (question.uid)}
            {@const open = openId === question.uid && !survey.deployed}
            <li class="card" class:open data-uid={question.uid} oninput={changed} onchange={changed}>
              {#if !survey.deployed}
                <button type="button" class="handle" id="handle-{question.uid}" aria-label="{nameOf(question)} 순서 바꾸기. 위아래 화살표 키로 옮깁니다"
                  onpointerdown={(e) => startDrag(e, (from, to) => reorder(section, from, to, `handle-${question.uid}`))}
                  onkeydown={(e) => handleKey(e, section, i)}><Icon name="more-horiz" /></button>
              {/if}
              {#if open}
                <QuestionCard {question} index={i} total={section.questions.length} onchange={changed}
                  onmove={(by) => step(section, i, by)} oncopy={() => copy(section, i)} onremove={() => remove(section, i)} />
              {:else}
                <fieldset disabled class="m-0 min-w-0 border-0 p-0"><QuestionView {question} prefix="ed" /></fieldset>
                <!-- 카드 어디를 눌러도 편집 -->
                {#if !survey.deployed}<button type="button" class="cover" onclick={() => select(question)}><span class="visually-hidden">{nameOf(question)} 편집</span></button>{/if}
              {/if}
            </li>
          {/each}
        </ol>
        {#if removed?.section === section.uid && removed.survey === survey.id}
          <p class="rule m-0 flex flex-wrap items-center justify-between gap-2">"{nameOf(removed.item)}" 질문을 삭제했습니다.
            <Button variant="outline" id="undo" onclick={() => undo(section)}>되돌리기</Button></p>
        {/if}
        {#if !survey.deployed}
          <div class="grid grid-cols-2 gap-2">
            <Button size="lg" variant="outline" onclick={() => add(section)}><Icon name="plus" />질문 추가<span class="visually-hidden"> ({section.name})</span></Button>
            <Button size="lg" variant="outline" onclick={() => add(section, 'info')}><Icon name="plus" />텍스트 추가<span class="visually-hidden"> ({section.name})</span></Button>
          </div>
        {/if}
      {/if}
    </div>
    </div>
  {/each}
  </div>
</div>

<dialog bind:this={deployDialog} aria-labelledby="dp-title" class="sheet wide">
  <h1 id="dp-title">{survey.term}에 배포할까요?</h1>
  <p>배포하면 이 버전은 고칠 수 없습니다.</p>
  <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2" onsubmit={deploy}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">배포</Button>
  </form>
</dialog>

<dialog bind:this={previewDialog} aria-labelledby="pv-title" closedby="any" onclose={() => (previewing = false)} class="m-auto box-border w-[min(390px,calc(100%-1rem))] max-h-[90dvh] rounded-2xl border border-[var(--silver)] bg-[var(--raised)] p-4 text-foreground">
  <h1 id="pv-title">{survey.title}</h1>
  <form method="dialog"><Button type="submit" variant="outline" autofocus><Icon name="xmark" />미리보기 닫기</Button></form>
  {#if survey.description}<p>{survey.description}</p>{/if}
  {#if previewing}<Preview sections={survey.sections} />{/if}
</dialog>
