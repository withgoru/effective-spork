<script lang="ts">
  // 설문 편집기(mockups/app/src/admin/Editor.svelte). 고친 것은 '저장'해야 서버의 임시 저장본이 된다.
  // 저장 전의 수정은 이 탭의 sessionStorage에도 두어, 다른 화면에 다녀와도 남는다.
  import { onMount, tick } from 'svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import arrowRight from 'iconoir/icons/regular/arrow-right.svg?raw';
  import handleIcon from 'iconoir/icons/regular/more-horiz.svg?raw';
  import plusIcon from 'iconoir/icons/regular/plus.svg?raw';
  import { draftKey } from '../account/drafts';
  import { ownerId } from '../storage/db';
  import { canonical } from '../survey/canonical';
  import type { Question, QuestionType, Stage } from '../survey/schema';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { Input } from '../ui/input';
  import { NativeSelect } from '../ui/native-select';
  import { Textarea } from '../ui/textarea';
  import { ApiError, call, createSurvey, explain, type SurveyDetail } from './api';
  import Dialog from './Dialog.svelte';
  import { changeType, clean, describe, duplicate, lines, MAX_QUESTIONS, nameOf, newQuestion, typeNames, type Draft, type PublishError } from './draft';
  import Problem from './Problem.svelte';
  import QuestionCard from './QuestionCard.svelte';
  import QuestionView from './QuestionView.svelte';
  import { flip, startDrag } from './reorder';
  import StageTabs from './StageTabs.svelte';
  import SurveyAssign from './SurveyAssign.svelte';
  import { announcer, startHere } from './ui.svelte';

  let { id }: { id: string } = $props();

  let detail = $state.raw<SurveyDetail>();
  let draft = $state<Draft>();
  /** 이 수정이 바탕으로 한 rev와, 서버에 저장된 내용 */
  let base = $state(0);
  let saved = $state('');
  let error = $state(''), busy = $state(false);
  let outdated = $state(false), restored = $state(false);
  let problems = $state.raw<PublishError[]>([]);
  let active = $state('ticket'), openId = $state('');
  let removed = $state.raw<{ stageId: string; at: number; q: Question }>();
  let previewStage = $state('ticket'), previewing = $state(false);
  let publishDialog = $state<Dialog>(), discardDialog = $state<Dialog>(), overwriteDialog = $state<Dialog>(), reloadDialog = $state<Dialog>(), pasteDialog = $state<Dialog>();
  let preview: HTMLDialogElement;
  let pasted = $state(''), pasteType = $state<QuestionType>('rating');
  const origin = new Map<string, { id: string; type: QuestionType }>();

  const dirty = $derived(!!draft && canonical(clean(draft)) !== saved);
  const stage = $derived(draft?.stages.find((s) => s.id === active));
  const full = $derived((stage?.questions.length ?? 0) >= MAX_QUESTIONS);
  const whenText: Record<string, string> = {
    always: '항상 보입니다.', boardedAtOrigin: '시발역에서 탔을 때만 보입니다.',
    alightedAtTerminus: '종착역에서 내렸을 때만 보입니다.', intermediate: '종착역 전에 내렸을 때만 보입니다.'
  };
  const at = $derived(draft?.stages.findIndex((s) => s.id === previewStage) ?? 0);
  const key = $derived(draftKey(ownerId, id));

  function show(next: SurveyDetail, keep?: { rev: number; draft: Draft }) {
    detail = next;
    saved = canonical(clean(next.draft));
    base = keep?.rev ?? next.rev;
    draft = keep?.draft ?? next.draft;
    restored = !!keep && dirty;
  }
  function backup(): { rev: number; draft: Draft } | undefined {
    try {
      const found = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      return found?.draft?.stages ? found : undefined;
    } catch {
      return undefined;
    }
  }
  const read = () => call<SurveyDetail>('GET', `/surveys/${encodeURIComponent(id)}`);
  onMount(() => void read().then((next) => show(next, backup()), (e) => (error = explain(e))));

  $effect(() => {
    if (!draft) return;
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify({ rev: base, draft }));
      else sessionStorage.removeItem(key);
    } catch {} // 저장이 막혀 있어도 편집은 계속한다
  });

  async function run(task: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    busy = true;
    error = '';
    try {
      await task();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'draft_outdated') outdated = true;
      else if (e instanceof ApiError && e.code === 'not_publishable') problems = e.detail.errors as PublishError[];
      else error = explain(e);
      return false;
    } finally {
      busy = false;
    }
  }
  async function put(baseRev: number) {
    const sent = clean(draft!);
    const next = await call<SurveyDetail>('PUT', `/surveys/${encodeURIComponent(id)}/draft`, { baseRev, draft: sent });
    detail = next;
    base = next.rev;
    saved = canonical(sent); // 보내는 동안 더 고친 것은 '저장 안 됨'으로 남는다
    outdated = restored = false;
  }
  const save = () => run(async () => (await put(base), announcer.say('저장했습니다.')));

  async function askPublish() {
    problems = [];
    if (dirty && !(await save())) return;
    publishDialog?.show();
  }
  const publish = () => run(async () => {
    const before = detail!.latestVersion;
    detail = await call<SurveyDetail>('POST', `/surveys/${encodeURIComponent(id)}/publish`, { rev: base });
    removed = undefined;
    announcer.say(detail.latestVersion === before ? `마지막 배포(버전 ${before})와 같아 새 버전을 만들지 않았습니다.` : `버전 ${detail.latestVersion}을 배포했습니다.`);
  });

  const overwrite = () => run(async () => (await put((await read()).rev), announcer.say('내 수정으로 저장했습니다.')));
  const reload = () => run(async () => {
    const next = await read();
    sessionStorage.removeItem(key);
    show(next);
    outdated = false;
    openId = '';
    removed = undefined;
    announcer.say('서버의 내용을 불러왔습니다.');
  });
  /** 내 수정을 버리지 않고 따로 남긴다 */
  const fork = () => run(async () => {
    const mine = clean(draft!);
    mine.title = `${mine.title} (내 수정)`.slice(0, 200);
    const made = await createSurvey({ title: mine.title });
    await call('PUT', `/surveys/${made.id}/draft`, { baseRev: made.rev, draft: mine });
    sessionStorage.removeItem(key);
    show(await read());
    outdated = false;
    announcer.say(`내 수정을 '${mine.title}' 설문으로 저장했습니다. 설문 목록에 있습니다.`);
  });

  async function focus(elementId: string) {
    await tick();
    document.getElementById(elementId)?.focus();
  }
  function select(q: Question) {
    openId = q.id;
    focus(`title-${q.id}`);
  }
  function add(target: Stage, type: QuestionType) {
    if (target.questions.length >= MAX_QUESTIONS) return;
    // 고른 문항이 있으면 바로 아래에, 아니면 끝에
    const at = target.questions.findIndex((q) => q.id === openId);
    const item = newQuestion(type);
    target.questions.splice(at === -1 ? target.questions.length : at + 1, 0, item);
    select(item);
  }
  function addPasted() {
    const target = stage!;
    const found = lines(pasted);
    if (!found.length) return;
    let made: Question[];
    if (pasteType === 'group') {
      const group = newQuestion('group', '평가 묶음');
      group.items = found.slice(0, 50).map((label) => ({ id: `i-${crypto.randomUUID()}`, label: label.slice(0, 500) }));
      made = [group];
    } else made = found.map((label) => newQuestion(pasteType, label));
    made = made.slice(0, MAX_QUESTIONS - target.questions.length);
    if (!made.length) return;
    target.questions.push(...made);
    pasted = '';
    announcer.say(pasteType === 'group' ? `항목 ${made[0].items!.length}개인 묶음을 넣었습니다.` : `질문 ${made.length}개를 넣었습니다.`);
    select(made[0]);
  }
  async function reorder(target: Stage, from: number, to: number, focusId: string) {
    const item = target.questions[from];
    await flip(document.getElementById('cards')!, () => {
      target.questions.splice(from, 1);
      target.questions.splice(to, 0, item);
    });
    announcer.say(`${nameOf(item)}, ${to + 1}번째로 옮겼습니다.`);
    document.getElementById(focusId)?.focus();
  }
  function step(target: Stage, i: number, by: number) {
    const uid = target.questions[i].id;
    // 누른 버튼이 끝에서 꺼지면 반대쪽 버튼으로
    const button = i + by === 0 ? 'down' : i + by === target.questions.length - 1 ? 'up' : by < 0 ? 'up' : 'down';
    reorder(target, i, i + by, `${button}-${uid}`);
  }
  function arrows(event: KeyboardEvent, target: Stage, i: number) {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    if (target.questions[i + by]) reorder(target, i, i + by, `handle-${target.questions[i].id}`);
  }
  function copy(target: Stage, i: number) {
    const item = duplicate($state.snapshot(target.questions[i]) as Question);
    target.questions.splice(i + 1, 0, item);
    announcer.say('질문을 복제했습니다.');
    select(item);
  }
  function remove(target: Stage, i: number) {
    const [q] = target.questions.splice(i, 1);
    removed = { stageId: target.id, at: i, q };
    openId = '';
    announcer.say('질문을 삭제했습니다. 되돌릴 수 있습니다.');
    focus('undo');
  }
  function undo(target: Stage) {
    const { at, q } = removed!;
    target.questions.splice(at, 0, q);
    removed = undefined;
    select(q);
  }
  function retype(target: Stage, i: number, type: QuestionType) {
    const next = changeType($state.snapshot(target.questions[i]) as Question, type, origin);
    target.questions[i] = next;
    openId = next.id;
    focus(`type-${next.id}`);
  }
  async function jump(error: PublishError) {
    const found = describe(draft!, error);
    active = found.stageId ?? active;
    if (found.questionId) openId = found.questionId;
    await tick();
    document.getElementById(found.questionId ? `title-${openId}` : error.code === 'title_required' ? 'sv-title' : 'sv-tab-name')?.focus();
  }
  async function openPreview() {
    previewStage = active;
    previewing = true;
    await tick();
    preview.showModal();
  }
</script>

<!-- 저장하지 않은 것이 있으면 창을 닫을 때 묻는다 -->
<svelte:window onbeforeunload={(e) => { if (dirty) e.preventDefault(); }} />

<div class="editor">
  <a href="#surveys" class="back"><Icon svg={arrowLeft} />설문 목록</a>
  <h1 class="m-0" tabindex="-1" {@attach startHere}>설문 편집</h1>
  <Problem text={error} />

  {#if draft && detail}
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="outline" onclick={openPreview}>휴대폰 미리보기</Button>
      <Button variant="outline" aria-disabled={busy || !dirty} onclick={() => dirty && save()}>저장</Button>
      <Button aria-disabled={busy} onclick={askPublish}>배포</Button>
      {#if restored}<Button variant="ghost" onclick={() => discardDialog?.show()}>저장 안 한 수정 버리기</Button>{/if}
    </div>
    <p class="m-0" role="status">
      <strong>{dirty ? '저장 안 됨' : '저장됨'}</strong> · {detail.latestVersion === null ? '배포한 적 없음' : `마지막 배포 버전 ${detail.latestVersion}`}{!dirty && detail.latestVersion !== null && detail.rev !== detail.publishedRev ? ' · 배포 안 한 수정 있음' : ''}
      {#if restored} · 저장하지 않았던 수정을 다시 불러왔습니다.{/if}
    </p>
    {#if detail.latestVersion !== null}<p class="m-0 text-muted-foreground">배포한 버전은 바뀌지 않습니다. 여기서 고친 것은 배포하면 새 버전이 되고, 이미 만든 평가는 처음 버전을 그대로 씁니다.</p>{/if}

    {#if outdated}
      <section class="rule-danger flex flex-col gap-2" aria-labelledby="outdated" role="group">
        <h2 id="outdated" class="m-0" tabindex="-1" {@attach startHere}>다른 곳에서 먼저 저장했습니다</h2>
        <p class="m-0">지금 내 수정은 저장되지 않았고 화면에 그대로 있습니다. 어떻게 할지 골라 주세요.</p>
        <div class="flex flex-wrap gap-2">
          <Button aria-disabled={busy} onclick={fork}>내 수정을 새 설문으로 저장</Button>
          <Button variant="outline" onclick={() => reloadDialog?.show()}>서버 내용 불러오기</Button>
          <Button variant="destructive" onclick={() => overwriteDialog?.show()}>내 수정으로 덮어쓰기</Button>
        </div>
      </section>
    {/if}

    {#if problems.length}
      <section class="rule-danger flex flex-col gap-2" aria-labelledby="problems">
        <h2 id="problems" class="m-0" tabindex="-1" {@attach startHere}>배포할 수 없습니다 ({problems.length}곳)</h2>
        <ul class="m-0 flex list-none flex-col p-0" role="list">
          {#each problems as p, i (i)}<li><Button variant="row" onclick={() => jump(p)}>{describe(draft, p).text}<Icon svg={arrowRight} /></Button></li>{/each}
        </ul>
      </section>
    {/if}

    <div class="rule flex flex-col gap-3">
      <div class="field"><label for="sv-title">설문 제목</label><Input id="sv-title" class="text-xl font-bold" maxlength={200} autocomplete="off" value={draft.title} oninput={(e) => (draft!.title = e.currentTarget.value)} /></div>
      <div class="field"><label for="sv-desc">설문 설명 (선택)</label><Textarea id="sv-desc" rows={2} maxlength={2000} value={draft.description ?? ''} oninput={(e) => (draft!.description = e.currentTarget.value)} /></div>
    </div>

    <StageTabs stages={draft.stages} {active} prefix="sv" onselect={(next) => ((active = next), (openId = ''))} />

    {#if stage}
      <div role="tabpanel" aria-labelledby="sv-tab-{stage.id}" class="flex flex-col gap-3">
        <div class="field"><label for="sv-tab-name">탭 이름</label><Input id="sv-tab-name" class="font-bold" maxlength={200} autocomplete="off" value={stage.name} oninput={(e) => (stage.name = e.currentTarget.value)} /></div>
        <p class="m-0 text-muted-foreground">{whenText[stage.when ?? 'always']} 탭의 순서와 조건은 고정입니다.</p>
        {#if stage.id === 'ticket'}
          <p class="rule m-0">승차권 정보는 영수증에서 읽는 고정 항목이라 편집할 수 없습니다.</p>
        {:else}
          <ol class="cards" id="cards" role="list">
            {#each stage.questions as q, i (q)}
              {const open = $derived(openId === q.id)}
              <li class={['card', { open }]} data-uid={q.id}>
                <button type="button" class="handle" id="handle-{q.id}" aria-label="{nameOf(q)} 순서 바꾸기. 위아래 화살표 키로 옮깁니다"
                  onpointerdown={(e) => startDrag(e, (from, to) => reorder(stage, from, to, `handle-${q.id}`))} onkeydown={(e) => arrows(e, stage, i)}><Icon svg={handleIcon} /></button>
                {#if open}
                  <QuestionCard {q} index={i} total={stage.questions.length} {full} onmove={(by) => step(stage, i, by)} oncopy={() => copy(stage, i)} onremove={() => remove(stage, i)} ontype={(type) => retype(stage, i, type)} />
                {:else}
                  <fieldset disabled class="m-0 min-w-0 border-0 p-0"><QuestionView {q} prefix="ed" /></fieldset>
                  <button type="button" class="cover" onclick={() => select(q)}><span class="visually-hidden">{nameOf(q)} 편집</span></button>
                {/if}
              </li>
            {:else}
              <li class="card">아직 질문이 없습니다.</li>
            {/each}
          </ol>
          {#if removed?.stageId === stage.id}
            <p class="rule m-0 flex flex-wrap items-center justify-between gap-2">"{nameOf(removed.q)}" 질문을 삭제했습니다.
              <Button variant="outline" id="undo" onclick={() => undo(stage)}>되돌리기</Button></p>
          {/if}
          <div class="flex flex-wrap gap-2">
            <Button size="lg" variant="outline" disabled={full} onclick={() => add(stage, 'rating')}><Icon svg={plusIcon} />질문 추가</Button>
            <Button size="lg" variant="outline" disabled={full} onclick={() => add(stage, 'info')}><Icon svg={plusIcon} />텍스트 추가</Button>
            <Button size="lg" variant="outline" disabled={full} onclick={() => pasteDialog?.show()}>여러 개 붙여넣기</Button>
          </div>
          {#if full}<p class="m-0">한 탭에는 질문을 {MAX_QUESTIONS}개까지 넣을 수 있습니다.</p>{/if}
        {/if}
      </div>
    {/if}

    <SurveyAssign surveyId={id} title={draft.title} versions={detail.versions} />
  {:else if !error}
    <p class="m-0" role="status">불러오는 중…</p>
  {/if}
</div>

<Dialog bind:this={publishDialog} title="배포할까요?">
  <p>지금 저장된 내용을 새 버전으로 배포합니다. 배포한 버전은 고치거나 지울 수 없습니다. 기수에 지정한 버전은 따로 바꿔야 합니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && publish()}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">배포하기</Button>
  </form>
</Dialog>

<Dialog bind:this={discardDialog} title="저장하지 않은 수정을 버릴까요?">
  <p>서버에 저장된 내용으로 돌아갑니다. 되돌릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && reload()}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">버리기</Button>
  </form>
</Dialog>
<Dialog bind:this={reloadDialog} title="서버 내용을 불러올까요?">
  <p>내 수정은 버려집니다. 되돌릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && reload()}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">불러오기</Button>
  </form>
</Dialog>
<Dialog bind:this={overwriteDialog} title="내 수정으로 덮어쓸까요?">
  <p>다른 곳에서 저장한 임시 저장본이 내 내용으로 바뀝니다. 되돌릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && overwrite()}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">덮어쓰기</Button>
  </form>
</Dialog>

<Dialog bind:this={pasteDialog} title="여러 개 붙여넣기">
  <form method="dialog" class="flex flex-col gap-3" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && addPasted()}>
    <div class="field"><label for="p-type">유형</label>
      <NativeSelect id="p-type" value={pasteType} onchange={(e) => (pasteType = e.currentTarget.value as QuestionType)}>
        {#each Object.entries(typeNames).filter(([t]) => t !== 'info') as [value, label] (value)}<option {value}>{label}</option>{/each}
      </NativeSelect></div>
    <div class="field"><label for="p-text">{pasteType === 'group' ? '한 줄에 항목 하나' : '한 줄에 질문 하나'}</label>
      <Textarea id="p-text" rows={6} autofocus value={pasted} oninput={(e) => (pasted = e.currentTarget.value)} /></div>
    <div class="actions">
      <Button type="submit" value="cancel" variant="outline">취소</Button>
      <Button type="submit" value="ok">넣기{lines(pasted).length ? ` (${lines(pasted).length}줄)` : ''}</Button>
    </div>
  </form>
</Dialog>

<dialog bind:this={preview} class="sheet preview" aria-labelledby="pv-title" onclose={() => (previewing = false)}>
  {#if previewing && draft}
    <h1 id="pv-title" class="mt-0 text-xl">{draft.title || '제목 없는 설문'} <span class="text-sm font-normal">미리보기</span></h1>
    <form method="dialog"><Button type="submit" variant="outline" autofocus>미리보기 닫기</Button></form>
    {#if draft.description}<p class="whitespace-pre-line">{draft.description}</p>{/if}
    <StageTabs stages={draft.stages} active={previewStage} prefix="pv" onselect={(next) => (previewStage = next)} />
    <div role="tabpanel" aria-labelledby="pv-tab-{previewStage}" class="flex flex-col gap-4 pt-3">
      {#if previewStage === 'ticket'}<p class="m-0">영수증에서 읽은 승차권 정보를 확인하는 화면입니다.</p>{/if}
      {#each previewStage === 'ticket' ? [] : draft.stages[at].questions as q (q)}
        <div class="rule"><QuestionView {q} prefix="pv" /></div>
      {/each}
    </div>
    <div class="mt-4 flex justify-between gap-2">
      <Button variant="outline" disabled={at === 0} onclick={() => ((previewStage = draft!.stages[at - 1].id), (preview.scrollTop = 0))}>이전</Button>
      <span class="self-center">{at + 1} / {draft.stages.length}</span>
      <Button disabled={at === draft.stages.length - 1} onclick={() => ((previewStage = draft!.stages[at + 1].id), (preview.scrollTop = 0))}>다음</Button>
    </div>
  {/if}
</dialog>
