<script lang="ts">
  import { liveQuery } from 'dexie';
  import { onMount, tick, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { APP_TITLE, SERVICE_NAME } from '../lib/name';
  import { page } from '$app/state';
  import { Button } from '../lib/ui/button';
  import Icon from '../lib/ui/icon/icon.svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import chevron from 'iconoir/icons/regular/nav-arrow-right.svg?raw';
  import checkIcon from 'iconoir/icons/regular/check.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { slot, stageFor, survey, type Survey } from '../lib/survey/schema';
  import { countLoad, createBlank, db, getBlank, getEvaluation, getOpen, getSurvey, listDrafts, listPhotos, loadAnswers, setOpen, type Evaluation, type Photo } from '../lib/storage/db';
  import { compressPending } from '../lib/storage/compress';
  import { visibleStages } from '../lib/survey/stages';
  import type { Ticket } from '../lib/survey/ticket';
  import ReviewScreen from '../lib/screen/ReviewScreen.svelte';
  import { status } from '../lib/storage/status.svelte';
  import EvaluationForm from '../lib/screen/EvaluationForm.svelte';
  import SaveWarning from '../lib/screen/SaveWarning.svelte';
  import DisplaySettings from '../lib/screen/DisplaySettings.svelte';
  import TestInfo from '../lib/screen/TestInfo.svelte';
  import { save, unsavedAnswers } from '../lib/screen/writes';
  import { evaluationName, when } from '../lib/screen/time';
  import { link, submissionOf, sync } from '../lib/sync/state.svelte';
  import type { Review } from '../lib/sync/sync';

  // 서버가 없는 빌드에는 전송 기능이 아예 들어가지 않는다
  const panel = __SYNC__ ? import('../lib/sync/SyncPanel.svelte') : undefined;
  const accountBar = __SYNC__ ? import('../lib/account/AccountBar.svelte') : undefined;
  const important = __SYNC__ ? import('../lib/talk/Important.svelte') : undefined;
  const surveys = __SYNC__ ? import('../lib/general/Home.svelte') : undefined;
  const push = __SYNC__ ? import('../lib/push/PushSetting.svelte') : undefined;
  const resultScreen = __SYNC__ ? import('../lib/screen/ResultScreen.svelte') : undefined;
  const assigned = __SYNC__ ? import('../lib/survey/assigned') : undefined;
  /** 기수에 지정된 설문. 없으면 앱에 담긴 설문을 쓴다 */
  let choices = $state.raw<{ survey: Survey; cohortName: string }[]>([]);
  let syncPanel = $state<{ reveal(): void }>();
  const submitLabels = { none: '제출 전', queued: '제출 대기', done: '제출 완료', changed: '제출 후 수정됨', failed: '제출하지 못함' };
  // 아주 좁은 화면에서는 아이콘을 빼서 경고 버튼이 두 줄을 넘지 않게 한다
  const headerAlert = 'max-[22rem]:px-1 max-[22rem]:[&_.icon]:hidden';
  const submitIcons: Record<string, string> = { done: checkIcon, failed: warningIcon };

  type Form = { evaluationId: string; survey: Survey; answers: Record<string, unknown>; photos: Photo[]; initialStage?: string; review?: Review };

  let ready = $state(false);
  let slow = $state(false);
  let dbError = $state('');
  let readError = $state('');
  /** 마지막으로 읽기에 실패한 열기를 다시 한다 */
  let reopen: () => void;
  let busy = $state(false);
  let form = $state.raw<Form | null>(null);
  let drafts = $state.raw<(Evaluation & { ticket?: Ticket })[]>([]);
  /** 아직 아무것도 적지 않아 목록에 없는 새 평가를 보고 있다 */
  const blank = $derived(!!form && !drafts.some((d) => d.id === form!.evaluationId));
  // 확정·불인정. 전송 상태를 읽기 전에는 평가를 열 때 읽은 것을 쓴다
  const verdict = $derived(!form ? undefined : sync.value ? sync.value.reviews.get(form.evaluationId) : form.review);

  async function listEvaluations() {
    const list = await listDrafts();
    const tickets = await db.answers.bulkGet(list.map((d): [string, string, string] => [d.id, 'ticket', 'ticket']));
    return list.map((d, i) => ({ ...d, ticket: tickets[i]?.value as Ticket | undefined }));
  }
  let loads = $state(0);
  let loadedAt = $state('');
  let warning: SaveWarning;
  // 검수는 history 항목 하나다. 뒤로 가기는 입력 화면으로 온다.
  const reviewing = $derived(!!page.state.review && !!form && page.state.evaluationId === form.evaluationId);
  /** 검수를 거친 입력 화면. 그때의 답은 낡았으므로 다시 읽어 새로 그린다. */
  let reviewed = $state.raw<Form | null>(null);
  /** 검수에서 누른 빠진 문항 */
  let fixing = '';

  /** 머리글의 전송 상태. 제출하지 않은 평가가 제출된 것처럼 보이면 안 되므로 제출 상태를 함께 말한다. */
  function headerText(): { icon?: string; text: string } {
    const local = !!sync.value?.pending || link.error === 'local';
    const stored = local ? '휴대폰에 저장됨' : '서버에 보관됨';
    if (!form) return { icon: local ? checkIcon : undefined, text: stored };
    const { state } = submissionOf(form.evaluationId);
    // 휴대폰의 저장소를 읽지 못하면 마지막으로 읽은 '제출 완료'는 낡았을 수 있다
    if (state === 'done') return link.error === 'local' ? { text: stored } : { icon: checkIcon, text: '제출 완료' };
    return { icon: state === 'failed' ? warningIcon : undefined, text: `${stored} · ${submitLabels[state]}` };
  }

  const message = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  const focusHeading = () => document.querySelector<HTMLElement>('main h1[tabindex]')?.focus();

  /** 저장된 내용을 읽은 뒤에만 입력 화면을 보여준다. resume이면 마지막에 고친 문항으로 간다. */
  async function open(evaluationId: string, { resume = false, question: asked = '', toReview = false } = {}) {
    busy = true;
    readError = '';
    try {
      const evaluation = await getEvaluation(evaluationId);
      const empty = evaluation ? undefined : await getBlank();
      if (!evaluation && empty?.id !== evaluationId) return;
      const [rows, photos, definition, review] = await Promise.all([
        loadAnswers(evaluationId),
        listPhotos(evaluationId),
        evaluation ? getSurvey(evaluation.surveyId, evaluation.surveyVersion) : empty!.survey,
        __SYNC__ ? db.meta.get(`sync:review:${evaluationId}`).then((e) => e?.value as Review | undefined) : undefined
      ]);
      // 시작할 때의 문항 정의가 없으면 다른 정의로 대신 그리지 않는다
      if (!definition) throw new Error('문항 정의가 없습니다');
      const answers = { ...Object.fromEntries(rows.map((a) => [slot(a.stageId, a.questionId), a.value])), ...unsavedAnswers(evaluationId) };
      // 돌아갈 문항: 부른 곳이 정한 문항, 없으면 마지막에 고친 문항
      const { lastQuestion, lastStage } = evaluation ?? {};
      const target = asked || (resume && lastQuestion ? slot(stageFor(definition, lastQuestion, lastStage), lastQuestion) : '');
      form = null;
      await tick();
      // 검수에서 돌아오면 '검수하기'가 있는 마지막 단계로
      const end = toReview ? visibleStages(definition, answers[slot('ticket', 'ticket')] as Ticket | undefined, answers).at(-1)?.id : undefined;
      form = { evaluationId, survey: definition, answers, photos, initialStage: end ?? target.split(':')[0], review };
      save(() => setOpen(evaluationId));
      // 뒤로 가기가 처음 화면으로 오도록 history 항목을 쌓는다. 이미 평가 항목이면 쌓지 않는다.
      if (page.state.evaluationId !== evaluationId) {
        await goto(location.href, { shallow: true, replace: !!page.state.evaluationId, state: { evaluationId }, persistState: true });
      }
      await tick();
      if (page.state.review) return; // 검수 화면이 스스로 초점을 잡는다
      const question = toReview ? document.querySelector<HTMLElement>('main [data-review]') : target ? document.getElementById(`q-${target}`) : null;
      if (question) {
        question.focus({ preventScroll: true });
        question.scrollIntoView({ block: toReview ? 'center' : 'start' });
      } else {
        window.scrollTo(0, 0);
        focusHeading();
      }
    } catch (e) {
      reopen = () => open(evaluationId, { resume, question: asked, toReview });
      readError = message(e);
    } finally {
      busy = false;
    }
  }

  async function start(chosen?: Survey) {
    busy = true;
    if (assigned && !chosen) {
      // 로그인한 직후에는 지정된 설문을 아직 모른다. 확인해 본 뒤에 시작한다(안 되면 앱에 담긴 것).
      const module = await assigned;
      let list = await module.assignedSurveys().catch(() => undefined);
      if (!list) {
        await module.refreshAssigned();
        list = await module.assignedSurveys().catch(() => undefined);
      }
      // 여러 개면 화면에서 고르게 한다
      if (list && list.length > 1) return void ((choices = list), (busy = false));
      chosen = list?.[0]?.survey;
    }
    // 평가는 첫 입력과 함께 만든다
    const created = await save(() => createBlank(chosen ?? survey));
    busy = false;
    if (created.ok) await open(created.result.id);
  }

  let leaving = false;
  /** "← 처음으로". 뒤로 가기와 같은 길을 가서 history가 쌓이지 않는다. */
  function back() {
    if (leaving) return; // 두 번 눌러 앱 밖으로 나가지 않게
    leaving = true;
    // 검수 화면에서 결과를 받았으면 입력 화면 항목도 건너뛴다
    history.go(verdict && page.state.review ? -2 : -1);
  }

  async function review() {
    if (!form || page.state.review) return;
    await goto(location.href, { shallow: true, state: { evaluationId: form.evaluationId, review: true }, persistState: true });
    window.scrollTo(0, 0);
  }

  /** 검수에서 문항으로. 뒤로 가기와 같은 길로 돌아가 history가 쌓이지 않는다. */
  function fix(stageId: string, questionId: string) {
    fixing = slot(stageId, questionId);
    back();
  }

  $effect(() => {
    if (page.state.review && form) reviewed = form;
  });

  // 뒤로·앞으로 가기에 화면을 맞춘다
  $effect(() => {
    const { evaluationId: id, review } = page.state;
    untrack(() => {
      leaving = false;
      if (!ready) return;
      const returned = !review && !!form && form === reviewed;
      const question = fixing;
      fixing = '';
      if (!id && form) home();
      else if (id && returned) open(id, question ? { question } : { toReview: true });
      else if (id && form?.evaluationId !== id) open(id, { resume: true });
    });
  });

  async function home() {
    form = null;
    save(() => setOpen(null));
    await tick();
    window.scrollTo(0, 0);
    focusHeading();
  }

  function discarded(evaluationId?: string, stageId?: string, questionId?: string) {
    // 열려 있는 평가의 입력을 버렸으면 저장된 내용으로 다시 그린다
    // 검수 화면은 저장소를 읽고 있고, 입력 화면은 돌아갈 때 다시 읽는다
    if (reviewing) document.querySelector<HTMLElement>('main h2[tabindex]')?.focus();
    else if (form && form.evaluationId === evaluationId) open(form.evaluationId, { question: stageId && questionId ? slot(stageId, questionId) : '' });
    else focusHeading();
  }

  // 저장 못 한 입력이 있거나 쓰는 중일 때만 닫기 전에 묻는다(지원하는 브라우저에서)
  $effect(() => {
    if (!status.error && !status.pending) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  });

  onMount(() => {
    const timer = setTimeout(() => (slow = true), 8000);
    let subscription: { unsubscribe(): void } | undefined;
    let cohorts: { unsubscribe(): void } | undefined;
    let gone = false;
    // 지정은 열 때, 돌아올 때, 연결될 때 다시 확인한다
    const refresh = () => void (document.visibilityState === 'visible' && assigned?.then((m) => m.refreshAssigned()));
    if (__SYNC__) {
      addEventListener('online', refresh);
      document.addEventListener('visibilitychange', refresh);
    }
    (async () => {
      try {
        await db.open();
        compressPending().catch(() => {});
        assigned?.then((m) => {
          if (gone) return;
          cohorts = liveQuery(m.assignedSurveys).subscribe({ next: (list) => (choices = list ?? []), error: () => {} });
          void m.refreshAssigned();
        });
        subscription = liveQuery(listEvaluations).subscribe({ next: (list) => (drafts = list), error: (e) => (readError = message(e)) });
        const counted = await save(countLoad);
        if (counted.ok) {
          loads = counted.result;
          loadedAt = new Date().toLocaleTimeString('ko-KR');
        }
        // 새로고침은 history 항목을, 새로 실행은 저장해 둔 평가를 따른다
        const id = page.state.evaluationId ?? (await getOpen());
        if (id) {
          ready = true;
          await open(id, { resume: true });
        }
      } catch (e) {
        dbError = message(e);
      }
      clearTimeout(timer);
      ready = true;
    })();
    return () => {
      clearTimeout(timer);
      subscription?.unsubscribe();
      cohorts?.unsubscribe();
      gone = true;
      removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  });
</script>

<svelte:head><title>{form ? `${form.survey.title} | ` : ''}{APP_TITLE}</title></svelte:head>

<header class="sticky top-0 z-[1] border-b border-[var(--silver)] bg-background pt-[env(safe-area-inset-top)]">
  <!-- 아주 좁은 화면에서는 이름이 한 줄을 다 쓰고, 전송 상태와 버튼이 다음 줄에 놓인다 -->
  <div class="mx-auto grid min-h-16 max-w-xl grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 px-4 py-1">
    <p class="m-0 font-bold max-[22rem]:col-span-2">{SERVICE_NAME}{#if !__SYNC__} <span class="text-sm font-normal text-muted-foreground">시험판</span>{/if}</p>
    <!-- 작성 중에는 한 줄을 비워 두어, 첫 저장 때 화면이 밀리지 않게 한다 -->
    <div class={['header-status col-start-1 row-start-2 max-w-full justify-self-start text-sm', form && 'min-h-[1lh]']}>
      {#if status.error}
        <Button variant="destructive" class={headerAlert} onclick={() => warning.reveal()}><Icon svg={warningIcon} />저장 안 됨 · 보기</Button>
      {:else if status.pending}
        <p class="m-0 text-sm text-muted-foreground">저장 중…</p>
      {:else if __SYNC__ && sync.value && (sync.value.total || sync.value.pending || sync.value.problems.length || sync.value.conflicts.length)}
        {#if sync.value.problems.length || sync.value.conflicts.length}
          <Button variant="destructive" class={headerAlert} onclick={() => syncPanel?.reveal()}><Icon svg={warningIcon} />전송 확인 필요 · 보기</Button>
        {:else if !blank}
          {const head = $derived(headerText())}
          <p class="with-icon m-0 text-sm text-muted-foreground max-[22rem]:[&>.icon]:hidden">{#if head.icon}<Icon svg={head.icon} />{/if}{head.text}</p>
        {/if}
      {:else if form && !blank && status.savedAt}
        <p class="with-icon m-0 text-sm text-muted-foreground max-[22rem]:[&>.icon]:hidden"><Icon svg={checkIcon} />저장됨 {status.savedAt}</p>
      {/if}
    </div>
    <div class="header-actions col-start-2 row-span-2 row-start-1 max-[22rem]:row-span-1 max-[22rem]:row-start-2">
      <DisplaySettings />
    </div>
  </div>
</header>
{#if __SYNC__}
  {#await accountBar then module}
    {#if module}<module.default />{/if}
  {/await}
{/if}

<main class="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-4 pb-24">
  <SaveWarning bind:this={warning} {drafts} ondiscard={discarded} />
  {#if readError}
    <p class="rule-danger m-0 font-bold text-destructive" role="alert">저장한 내용을 불러오지 못했습니다. 앱을 닫았다가 다시 열어 주세요. ({readError})</p>
  {/if}

  {#if dbError}
    <h1 class="m-0">저장 공간을 열 수 없습니다</h1>
    <p class="rule-danger m-0 font-bold text-destructive" role="alert">지금은 입력할 수 없습니다. 비공개(시크릿) 창이라면 일반 창에서 열고, 아니면 앱을 닫았다가 다시 열어 주세요. ({dbError})</p>
  {:else if !ready}
    <p class="m-0" role="status">불러오는 중…</p>
    {#if slow}<p class="m-0">오래 걸리면 이 앱이 열린 다른 창을 모두 닫고 다시 열어 주세요.</p>{/if}
  {:else if __SYNC__ && form && verdict}
    {#await resultScreen then module}
      {#if module}<module.default evaluationId={form.evaluationId} survey={form.survey} review={verdict} onback={back} />{/if}
    {/await}
  {:else if form && reviewing}
    <ReviewScreen evaluationId={form.evaluationId} survey={form.survey} onfix={fix} onback={back} />
  {:else if form && form === reviewed}
    <!-- 검수에서 돌아와 다시 읽는 중. 그때의 낡은 답은 그리지 않는다 -->
    {#if readError}
      <Button size="lg" onclick={() => reopen()}>다시 불러오기</Button>
      <Button size="lg" variant="outline" onclick={back}><Icon svg={arrowLeft} />처음으로</Button>
    {:else}
      <p class="m-0" role="status">불러오는 중…</p>
    {/if}
  {:else if form}
    {#key form}
      <EvaluationForm {...form} onhome={back} onreview={review} />
    {/key}
  {:else}
    <h1 class="m-0" tabindex="-1">{__SYNC__ ? '내 평가' : '저장 시험'}</h1>
    {#if !__SYNC__}
      <p class="m-0">서버가 없는 시험판이라 <strong>아무것도 제출되지 않습니다</strong>. 내용은 이 기기에만 저장됩니다.</p>
      <p class="m-0 text-muted-foreground"><strong>가짜 내용만</strong> 입력해 주세요. 실제 이름이나 승차권 사진은 넣지 마세요.</p>
    {/if}
    {#if __SYNC__}
      {#await important then module}
        {#if module}<module.default />{/if}
      {/await}
      {#await surveys then module}
        {#if module}<module.default />{/if}
      {/await}
    {/if}
    {#if choices.length > 1}
      <h2 class="m-0">새 평가 시작</h2>
      {#each choices as c (`${c.survey.id}:${c.survey.version}`)}
        <Button size="lg" class="h-auto py-2" disabled={busy} onclick={() => start(c.survey)}>{c.survey.title} 시작 ({c.cohortName})</Button>
      {/each}
    {:else}
      {#if choices.length}<p class="m-0">이번 설문: <strong>{choices[0].survey.title}</strong></p>{/if}
      <Button size="lg" disabled={busy} onclick={() => start()}>새 평가 시작</Button>
    {/if}
    {#if __SYNC__}
      {#await push then module}
        {#if module}<module.default compact />{/if}
      {/await}
    {/if}
    {#if drafts.length}
      <h2 class="m-0">{__SYNC__ ? '평가 목록' : '작성 중인 평가'}</h2>
      <ul class="m-0 flex list-none flex-col border-t border-[var(--silver)] p-0" role="list">
        {#each drafts as draft (draft.id)}
          {const state = $derived(__SYNC__ ? submissionOf(draft.id).state : undefined)}
          <li>
            <Button variant="row" size="lg" disabled={busy} onclick={() => open(draft.id, { resume: true })}>
              <span class="flex min-w-0 flex-col">
                {const review = $derived(__SYNC__ ? sync.value?.reviews.get(draft.id) : undefined)}
                <span>{evaluationName(draft.ticket, draft.createdAt)}</span>
                <span class="text-sm font-normal text-muted-foreground">{review ? '결과 보기' : state === 'done' || state === 'queued' ? '내용 보기' : '이어서 작성'} · 마지막 수정 {when(draft.updatedAt)}</span>
                {#if review}
                  <span class="text-sm">{review.status === 'confirmed' ? '확정' : '불인정 · 눌러서 확인'}</span>
                {/if}
                {#if state && !review}
                  <span class="with-icon text-sm">{#if submitIcons[state]}<Icon svg={submitIcons[state]} />{/if}{submitLabels[state]}</span>
                {/if}
              </span>
              <Icon svg={chevron} />
            </Button>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if __SYNC__ && ready && !dbError}
    {#await panel then module}
      {#if module}<module.default bind:this={syncPanel} />{/if}
    {/await}
  {/if}

  <TestInfo {loads} {loadedAt} />
</main>
