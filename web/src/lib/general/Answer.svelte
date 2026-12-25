<script lang="ts">
  // 설문 하나에 답한다. 입력마다 휴대폰에 적고, 기명은 서버에도 임시 저장한다.
  import { liveQuery } from 'dexie';
  import { onMount, tick } from 'svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import arrowRight from 'iconoir/icons/regular/arrow-right.svg?raw';
  import checkIcon from 'iconoir/icons/regular/check.svg?raw';
  import chevron from 'iconoir/icons/regular/nav-arrow-right.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { checkSession } from '../account/session';
  import Field from '../questions/Field.svelte';
  import RatingQuestion from '../questions/RatingQuestion.svelte';
  import StageNav from '../screen/StageNav.svelte';
  import { save } from '../screen/writes';
  import Dialog from '../staff/Dialog.svelte';
  import '../staff/staff.css';
  import { startHere } from '../staff/ui.svelte';
  import { DEBOUNCE, run } from '../sync/scheduler';
  import { go } from '../talk/route.svelte';
  import { shortTime } from '../talk/store';
  import { answerable, slot, type Rating } from '../survey/schema';
  import { missingItems, type Missing } from '../survey/stages';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { cleared, detail, discard, fetchSurvey, local, queueSubmit, rejection, write, type Answers, type Detail, type Local } from './store';
  import Summary from './Summary.svelte';

  let { id }: { id: string } = $props();

  let survey = $state.raw<Detail>();
  let record = $state.raw<Local>();
  let values = $state<Answers>({});
  let loaded = $state(false);
  let wiped = $state(false);
  let current = $state('');
  /** 서버의 임시 저장본을 합쳐 값이 바뀐 문항. 입력칸을 새로 그린다 */
  let renewed = $state<Record<string, number>>({});
  let missing = $state.raw<Missing[]>([]);
  let merged = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** 제출을 누른 뒤에는 저장이 끝나기 전에도 고치지 않는다 */
  let sending = $state(false);
  let confirmDialog = $state<Dialog>(), discardDialog = $state<Dialog>();

  const stages = $derived(survey?.definition.stages ?? []);
  const index = $derived(Math.max(0, stages.findIndex((s) => s.id === current)));
  const stage = $derived(stages[index]);
  const locked = $derived(sending || !!record?.submit);
  const done = $derived(!!survey?.answered);
  const closed = $derived(!!survey?.closed);
  const asSurvey = () => ({ id, version: 0, ...survey!.definition });
  const slotted = () => Object.fromEntries(stages.flatMap((s) => answerable(s.questions).map((q) => [slot(s.id, q.id), values[q.id]])));
  const items = $derived.by(() => {
    if (!survey) return [];
    const left = missingItems(asSurvey(), slotted(), []);
    return stages.map((s) => {
      const required = answerable(s.questions).filter((q) => q.required);
      return { id: s.id, name: s.name, total: required.length, done: required.length - left.filter((m) => m.stageId === s.id && required.some((q) => q.id === m.questionId)).length };
    });
  });
  const failed = $derived(record?.error);

  onMount(() => {
    let subscription: { unsubscribe(): void } | undefined;
    let gone = false;
    (async () => {
      // 연결돼 있으면 새로 받아 온 뒤에 그린다. 안 되면 담아 둔 것으로 답한다
      try {
        if (navigator.onLine !== false && (await checkSession()) === 'ok') await fetchSurvey(id);
      } catch {}
      const [found, written, others] = await Promise.all([detail(id), local(id), cleared()]);
      if (gone) return;
      wiped = others.includes(id);
      survey = found;
      record = written;
      merged = written?.merged ?? 0;
      values = { ...(written?.answers ?? found?.draftAnswers?.answers) };
      current = found?.definition.stages[0].id ?? '';
      loaded = true;
      subscription = liveQuery(async () => [await detail(id), await local(id), await cleared()] as const).subscribe(([next, mine, others]) => {
        wiped = others.includes(id);
        survey = next;
        record = mine;
        if (!mine || mine.merged === merged) return;
        merged = mine.merged;
        for (const [q, value] of Object.entries(mine.answers)) {
          if (mine.dirty.includes(q)) continue;
          values[q] = value;
          renewed[q] = (renewed[q] ?? 0) + 1;
        }
      });
    })();
    return () => {
      gone = true;
      subscription?.unsubscribe();
      // 화면을 떠나면 바로 보낸다
      if (timer) (clearTimeout(timer), void run());
    };
  });

  function change(questionId: string, value: unknown) {
    if (locked) return;
    values[questionId] = value;
    missing = [];
    const anonymous = survey!.anonymous;
    void save(() => write(id, anonymous, questionId, value), value).then(() => {
      if (anonymous) return;
      clearTimeout(timer);
      timer = setTimeout(() => ((timer = undefined), void run()), DEBOUNCE);
    });
  }

  async function remove() {
    const left = survey?.removed;
    await discard(id);
    // 대상에서 빠진 설문은 함께 없어지므로 목록으로 간다
    if (left) await go('surveys');
  }

  async function move(next: string) {
    current = next;
    await tick();
    const title = document.getElementById('gs-stage');
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: 'start' });
  }
  async function fix(m: Missing) {
    current = m.stageId;
    await tick();
    const node = document.getElementById(`q-g-${m.questionId}`);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: 'start' });
  }
  async function review() {
    missing = missingItems(asSurvey(), slotted(), []);
    if (!missing.length) return confirmDialog!.show();
    await tick();
    document.getElementById('gs-missing')?.focus();
  }
  async function submit() {
    sending = true;
    clearTimeout(timer);
    timer = undefined;
    const known = new Set(stages.flatMap((s) => answerable(s.questions).map((q) => q.id)));
    const answers = Object.fromEntries(Object.entries($state.snapshot(values)).filter(([q]) => known.has(q)));
    const queued = await save(() => queueSubmit(id, survey!.anonymous, answers));
    if (queued.ok) {
      record = await local(id);
      await run();
    }
    sending = false;
    await tick();
    document.getElementById('gs-status')?.focus();
  }
</script>

<a href="#surveys" class="back"><Icon svg={arrowLeft} />설문 목록</a>
{#if !loaded}
  <p class="m-0" role="status">불러오는 중…</p>
{:else if !survey}
  <h1 class="m-0" tabindex="-1" {@attach startHere}>설문</h1>
  <p class="m-0">설문을 불러오지 못했습니다. 인터넷에 연결한 뒤 다시 열어 주세요. 대상이 아닌 설문은 볼 수 없습니다.</p>
{:else}
  <h1 class="m-0" tabindex="-1" {@attach startHere}>{survey.definition.title}</h1>
  {#if survey.definition.description}<p class="m-0 whitespace-pre-line">{survey.definition.description}</p>{/if}
  <p class="m-0 font-bold">{survey.anonymous ? '익명 설문 · 관리자에게 이름이 표시되지 않습니다. 쓴 글은 그대로 관리자에게 보입니다.' : '기명 설문 · 관리자에게 이름과 답이 표시됩니다.'}</p>
  {#if survey.closesAt && !done && !survey.removed}<p class="m-0 text-muted-foreground">{closed ? '마감했습니다' : `${shortTime(survey.closesAt)} 마감`}</p>{/if}

  <div id="gs-status" role="status" tabindex="-1" class="empty:sr-only">
    {#if record?.submit}
      <p class="rule with-icon m-0 font-bold"><Icon svg={warningIcon} />휴대폰에 저장됨 · 아직 제출되지 않았습니다. 인터넷이 연결되면 보냅니다.</p>
      <Button variant="outline" class="mt-2" onclick={() => run(true)}>지금 보내기</Button>
    {:else if failed}
      <p class="rule-danger with-icon m-0 font-bold text-destructive"><Icon svg={warningIcon} />{rejection(failed)} 적은 답은 휴대폰에 남아 있습니다.</p>
    {:else if done}
      <p class="rule with-icon m-0 font-bold"><Icon svg={checkIcon} />제출했습니다.</p>
      {#if wiped}<p class="m-0">다른 휴대폰에서 이미 제출해, 이 휴대폰에 쓰던 답은 지웠습니다.</p>{/if}
    {/if}
  </div>

  {#if done && !locked}
    {#if survey.anonymous}
      <p class="m-0">익명 설문은 제출한 답을 다시 보거나 고칠 수 없습니다.</p>
    {:else if survey.response}
      <h2 class="m-0">제출한 답</h2>
      <Summary definition={survey.definition} answers={survey.response.answers} />
    {/if}
  {/if}
  {#if record && (closed || done) && !locked}
    <h2 class="m-0">제출하지 않은 답</h2>
    <Summary definition={survey.definition} answers={record.answers} />
    <Button variant="outline" class="self-start" onclick={() => discardDialog?.show()}>이 휴대폰에서 지우기</Button>
  {:else if !done && closed && !locked}
    <p class="m-0">마감한 설문이라 답할 수 없습니다.</p>
  {:else if !done}
    <p class="m-0 text-sm text-muted-foreground">
      {survey.anonymous ? '쓰는 중인 답은 이 휴대폰에만 저장하고, 제출하면 지웁니다.' : '쓰는 중인 답은 서버에도 임시 저장하며, 제출하기 전에는 관리자에게 보이지 않습니다.'} 제출한 뒤에는 고칠 수 없습니다. (선택) 표시가 없는 항목은 필수입니다.
    </p>
    {#if stages.length > 1}<StageNav {items} label="설문 탭" current={stage.id} onmove={move} />{/if}
    <h2 id="gs-stage" class={['m-0 scroll-mt-4', stages.length === 1 && 'visually-hidden']} tabindex="-1">{stage.name}</h2>
    <fieldset class="m-0 flex min-w-0 flex-col gap-4 border-0 p-0" disabled={locked}>
      <legend class="visually-hidden">{stage.name}의 문항</legend>
      {#key stage.id}
        {#each stage.questions as q (q.id)}
          <div id="q-g-{q.id}" class="rule" role="group" aria-label={q.label || '안내'} tabindex="-1">
            {#if q.type === 'group'}
              <div class="flex flex-col gap-5">
                <h3 class="m-0">{q.label}{#if !q.required}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</h3>
                {#if q.hint}<p class="m-0 text-sm text-muted-foreground">{q.hint}</p>{/if}
                {#each q.items ?? [] as item (item.id)}
                  <div id="q-g-{item.id}" role="group" aria-label="{q.label} - {item.label}" tabindex="-1">
                    {#key renewed[item.id]}
                      <RatingQuestion id="g-{item.id}" label={item.label} required={q.required} value={values[item.id] as Rating | undefined} onchange={(v) => change(item.id, v)} />
                    {/key}
                  </div>
                {/each}
              </div>
            {:else}
              {#key renewed[q.id]}
                <Field id="g-{q.id}" {q} value={values[q.id]} onchange={(v) => change(q.id, v)} />
              {/key}
            {/if}
          </div>
        {/each}
      {/key}
    </fieldset>

    {#if missing.length}
      <section class="rule-danger flex flex-col gap-2" aria-labelledby="gs-missing">
        <h2 id="gs-missing" class="m-0" tabindex="-1">고쳐야 할 항목 {missing.length}개</h2>
        <ul class="m-0 flex list-none flex-col p-0" role="list">
          {#each missing as m (slot(m.stageId, m.questionId))}
            <li><Button variant="row" size="lg" onclick={() => fix(m)}>
              <span class="flex min-w-0 flex-col"><span>{m.label}</span>
                <span class="text-sm font-normal">{m.problem === 'reason' ? '점검하지 못한 이유를 적어 주세요' : (m.note ?? '답해 주세요')}</span></span>
              <Icon svg={chevron} />
            </Button></li>
          {/each}
        </ul>
      </section>
    {/if}

    <div class="rule flex flex-col gap-2">
      {#if index < stages.length - 1}
        <Button size="lg" class="h-auto py-2" onclick={() => move(stages[index + 1].id)}>다음: {stages[index + 1].name}<Icon svg={arrowRight} /></Button>
      {:else if !locked}
        <Button size="lg" onclick={review}>제출</Button>
      {/if}
      {#if index > 0}
        <Button size="lg" variant="outline" class="h-auto py-2" onclick={() => move(stages[index - 1].id)}><Icon svg={arrowLeft} />이전: {stages[index - 1].name}</Button>
      {/if}
    </div>
  {/if}
{/if}

<Dialog bind:this={confirmDialog} title="제출할까요?">
  <p class="mt-0">제출한 뒤에는 고칠 수 없습니다.{survey?.anonymous ? ' 관리자에게 이름이 표시되지 않습니다. 쓴 글은 그대로 관리자에게 보입니다.' : ''}</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && submit()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">제출하기</Button>
  </form>
</Dialog>

<Dialog bind:this={discardDialog} title="이 답을 지울까요?">
  <p class="mt-0">제출되지 않은 답이 이 휴대폰에서 지워지며 되돌릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && remove()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">지우기</Button>
  </form>
</Dialog>
