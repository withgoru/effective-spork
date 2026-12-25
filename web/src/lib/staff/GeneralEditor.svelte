<script lang="ts">
  // 배포 전 편집. '저장'해야 서버에 남고, 그 전의 수정은 평가 설문 편집기처럼 이 탭에 둔다.
  import { onMount, tick, untrack } from 'svelte';
  import arrowRight from 'iconoir/icons/regular/arrow-right.svg?raw';
  import plusIcon from 'iconoir/icons/regular/plus.svg?raw';
  import { draftKey } from '../account/drafts';
  import { ownerId } from '../storage/db';
  import { canonical } from '../survey/canonical';
  import { fromKorea, koreaTime, toKorea } from '../talk/store';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import Icon from '../ui/icon/icon.svelte';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
  import { Textarea } from '../ui/textarea';
  import { ApiError, call, cohortNames, cohorts, explain, type Cohort } from './api';
  import Dialog from './Dialog.svelte';
  import { clean, describe, type Draft, type PublishError } from './draft';
  import { path, putGeneral, type GeneralDetail } from './general';
  import Problem from './Problem.svelte';
  import QuestionList from './QuestionList.svelte';
  import StageTabs from './StageTabs.svelte';
  import { announcer, startHere } from './ui.svelte';

  let { loaded, onpublished }: { loaded: GeneralDetail; onpublished: (next: GeneralDetail) => void } = $props();
  const id = untrack(() => loaded.id);
  const key = draftKey(ownerId, `general:${id}`);
  const MAX_TABS = 20;

  type Form = { draft: Draft; anonymous: boolean; all: boolean; cohortIds: string[]; opensAt: string; closesAt: string };
  const formOf = (d: GeneralDetail): Form => ({
    draft: d.draft, anonymous: d.anonymous, all: !d.cohortIds, cohortIds: d.cohortIds ?? [],
    opensAt: d.opensAt ? toKorea(d.opensAt) : '', closesAt: d.closesAt ? toKorea(d.closesAt) : ''
  });
  const bodyOf = (f: Form) => ({
    draft: clean(f.draft), anonymous: f.anonymous,
    ...(!f.all && f.cohortIds.length && { cohortIds: f.cohortIds }),
    ...(f.opensAt && { opensAt: fromKorea(f.opensAt) }),
    ...(f.closesAt && { closesAt: fromKorea(f.closesAt) })
  });

  function backup(): { rev: number; form: Form } | undefined {
    try {
      const found = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      return found?.form?.draft?.stages ? found : undefined;
    } catch {
      return undefined;
    }
  }
  const first = untrack(() => loaded);
  const kept = backup();
  let form = $state<Form>(kept?.form ?? formOf(first));
  /** 이 수정이 바탕으로 한 rev와, 서버에 저장된 내용 */
  let base = $state(kept?.rev ?? first.rev);
  let saved = $state(canonical(bodyOf(formOf(first))));
  let groups = $state.raw<Cohort[]>([]);
  let error = $state(''), busy = $state(false), outdated = $state(false);
  let problems = $state.raw<PublishError[]>([]);
  let active = $state(untrack(() => form.draft.stages[0].id)), openId = $state('');
  let questions = $state<QuestionList>();
  let publishDialog = $state<Dialog>(), reloadDialog = $state<Dialog>(), overwriteDialog = $state<Dialog>(), tabDialog = $state<Dialog>();

  const dirty = $derived(canonical(bodyOf(form)) !== saved);
  const restored = !!kept;
  const at = $derived(Math.max(0, form.draft.stages.findIndex((s) => s.id === active)));
  const stage = $derived(form.draft.stages[at]);

  onMount(() => void cohorts().then((found) => (groups = found), (e) => (error = explain(e))));

  $effect(() => {
    const snapshot = JSON.stringify({ rev: base, form });
    try {
      if (dirty) sessionStorage.setItem(key, snapshot);
      else sessionStorage.removeItem(key);
    } catch {} // 저장이 막혀 있어도 편집은 계속한다
  });

  const messages: Record<string, string> = {
    audience_too_small: '익명 설문은 대상이 5명 이상이어야 배포할 수 있습니다.',
    invalid_period: '마감 시각은 시작 시각과 지금보다 뒤여야 합니다.',
    cohort_ended: '종료한 기수에는 배포할 수 없습니다. 대상을 바꿔 주세요.',
    unknown_cohort: '없는 기수가 들어 있습니다. 대상을 다시 골라 주세요.',
    survey_published: '이미 배포한 설문이라 고칠 수 없습니다. 화면을 다시 열어 주세요.'
  };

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
      else error = (e instanceof ApiError && messages[e.code]) || explain(e);
      return false;
    } finally {
      busy = false;
    }
  }
  async function put(baseRev: number) {
    if (!form.all && !form.cohortIds.length) throw new Error('대상 기수를 하나 이상 골라 주세요.');
    const sent = bodyOf(form);
    const next = await putGeneral(id, { baseRev, ...sent });
    base = next.rev;
    saved = canonical(sent); // 보내는 동안 더 고친 것은 '저장 안 됨'으로 남는다
    outdated = false;
  }
  const save = () => run(async () => (await put(base), announcer.say('저장했습니다.')));
  async function askPublish() {
    problems = [];
    if (dirty && !(await save())) return;
    publishDialog?.show();
  }
  const publish = () => run(async () => {
    const next = await call<GeneralDetail>('POST', `${path(id)}/publish`, { rev: base });
    sessionStorage.removeItem(key);
    announcer.say('배포했습니다.');
    onpublished(next);
  });
  const read = () => call<GeneralDetail>('GET', path(id));
  const overwrite = () => run(async () => (await put((await read()).rev), announcer.say('내 수정으로 저장했습니다.')));
  const reload = () => run(async () => {
    const next = await read();
    sessionStorage.removeItem(key);
    if (next.publishedAt) return onpublished(next);
    form = formOf(next);
    base = next.rev;
    saved = canonical(bodyOf(formOf(next)));
    active = form.draft.stages[0].id;
    openId = '';
    outdated = false;
    questions?.forget();
    announcer.say('서버의 내용을 불러왔습니다.');
  });

  function addTab() {
    const tab = { id: `s-${crypto.randomUUID()}`, name: `탭 ${form.draft.stages.length + 1}`, when: 'always' as const, questions: [] };
    form.draft.stages.push(tab);
    active = tab.id;
    openId = '';
  }
  function removeTab() {
    const i = at;
    form.draft.stages.splice(i, 1);
    active = form.draft.stages[Math.max(0, i - 1)].id;
    openId = '';
    announcer.say('탭을 삭제했습니다.');
  }
  function moveTab(by: number) {
    const [tab] = form.draft.stages.splice(at, 1);
    form.draft.stages.splice(at + by, 0, tab);
    active = tab.id;
  }
  async function jump(problem: PublishError) {
    const found = describe(form.draft, problem);
    active = found.stageId ?? active;
    if (found.questionId) openId = found.questionId;
    await tick();
    document.getElementById(found.questionId ? `title-${openId}` : problem.code === 'title_required' ? 'g-title' : 'g-tab-name')?.focus();
  }
  const problemText = (p: PublishError) => (p.code === 'no_questions' ? '답할 질문이 하나 이상 있어야 합니다' : describe(form.draft, p).text);
</script>

<svelte:window onbeforeunload={(e) => { if (dirty) e.preventDefault(); }} />

<Problem text={error} />
<div class="flex flex-wrap items-center gap-2">
  <Button variant="outline" aria-disabled={busy || !dirty} onclick={() => dirty && save()}>저장</Button>
  <Button aria-disabled={busy} onclick={askPublish}>배포</Button>
  {#if restored && dirty}<Button variant="ghost" onclick={() => reloadDialog?.show()}>저장 안 한 수정 버리기</Button>{/if}
</div>
<p class="m-0" role="status"><strong>{dirty ? '저장 안 됨' : '저장됨'}</strong> · 아직 배포하지 않았습니다{restored && dirty ? ' · 저장하지 않았던 수정을 다시 불러왔습니다.' : ''}</p>

{#if outdated}
  <section class="rule-danger flex flex-col gap-2" aria-labelledby="outdated">
    <h2 id="outdated" class="m-0" tabindex="-1" {@attach startHere}>다른 곳에서 먼저 저장했습니다</h2>
    <p class="m-0">지금 내 수정은 저장되지 않았고 화면에 그대로 있습니다.</p>
    <div class="flex flex-wrap gap-2">
      <Button variant="outline" onclick={() => reloadDialog?.show()}>서버 내용 불러오기</Button>
      <Button variant="destructive" onclick={() => overwriteDialog?.show()}>내 수정으로 덮어쓰기</Button>
    </div>
  </section>
{/if}
{#if problems.length}
  <section class="rule-danger flex flex-col gap-2" aria-labelledby="problems">
    <h2 id="problems" class="m-0" tabindex="-1" {@attach startHere}>배포할 수 없습니다 ({problems.length}곳)</h2>
    <ul class="m-0 flex list-none flex-col p-0" role="list">
      {#each problems as p, i (i)}<li><Button variant="row" class="h-auto" onclick={() => jump(p)}>{problemText(p)}<Icon svg={arrowRight} /></Button></li>{/each}
    </ul>
  </section>
{/if}

<div class="rule flex flex-col gap-3">
  <div class="field"><label for="g-title">설문 제목</label><Input id="g-title" class="text-xl font-bold" maxlength={200} autocomplete="off" value={form.draft.title} oninput={(e) => (form.draft.title = e.currentTarget.value)} /></div>
  <div class="field"><label for="g-desc">설문 설명 (선택)</label><Textarea id="g-desc" rows={2} maxlength={2000} value={form.draft.description ?? ''} oninput={(e) => (form.draft.description = e.currentTarget.value)} /></div>
</div>

<fieldset class="rule m-0 flex min-w-0 flex-col border-x-0 border-b-0 p-0 pt-5">
  <legend class="float-left w-full p-0 text-lg font-bold" id="g-name-legend">이름 표시</legend>
  <RadioGroup aria-labelledby="g-name-legend" value={form.anonymous ? 'anonymous' : 'named'} onValueChange={(v) => (form.anonymous = v === 'anonymous')}>
    <div class="check-row"><RadioGroupItem id="g-named" value="named" /><Label for="g-named">기명 (누가 무엇을 답했는지 보임)</Label></div>
    <div class="check-row"><RadioGroupItem id="g-anonymous" value="anonymous" /><Label for="g-anonymous">익명 (관리자에게 이름이 표시되지 않음)</Label></div>
  </RadioGroup>
  {#if form.anonymous}<p class="m-0 text-muted-foreground">결과는 마감한 뒤, 5명 이상이 답했을 때만 볼 수 있습니다. 대상이 5명 미만이면 배포할 수 없습니다. 쓴 글은 그대로 보입니다.</p>{/if}
</fieldset>

<fieldset class="rule m-0 flex min-w-0 flex-col border-x-0 border-b-0 p-0 pt-5">
  <legend class="float-left w-full p-0 text-lg font-bold" id="g-to-legend">대상</legend>
  <RadioGroup aria-labelledby="g-to-legend" value={form.all ? 'all' : 'some'} onValueChange={(v) => (form.all = v === 'all')}>
    <div class="check-row"><RadioGroupItem id="g-all" value="all" /><Label for="g-all">평가자 모두</Label></div>
    <div class="check-row"><RadioGroupItem id="g-some" value="some" /><Label for="g-some">고른 기수</Label></div>
  </RadioGroup>
  {#if !form.all}
    <div class="ps-8">
      {#each groups.filter((c) => c.status !== 'ended' || form.cohortIds.includes(c.id)) as c (c.id)}
        <div class="check-row"><Checkbox id="g-c-{c.id}" checked={form.cohortIds.includes(c.id)} onCheckedChange={(on) => (form.cohortIds = on ? [...form.cohortIds, c.id].sort() : form.cohortIds.filter((x) => x !== c.id))} /><Label for="g-c-{c.id}">{c.name} ({cohortNames[c.status]})</Label></div>
      {:else}
        <p class="m-0">준비 중이거나 운영 중인 기수가 없습니다.</p>
      {/each}
    </div>
  {/if}
</fieldset>

<div class="rule fields">
  <div class="field"><label for="g-opens">시작 (선택, 한국 시간)</label><Input id="g-opens" type="datetime-local" value={form.opensAt} oninput={(e) => (form.opensAt = e.currentTarget.value)} /></div>
  <div class="field"><label for="g-closes">마감 (선택, 한국 시간)</label><Input id="g-closes" type="datetime-local" value={form.closesAt} oninput={(e) => (form.closesAt = e.currentTarget.value)} /></div>
</div>
<p class="m-0 text-muted-foreground">시작을 비우면 배포할 때 열리고, 마감을 비우면 직접 마감할 때까지 열립니다.</p>

<div class="rule"><StageTabs label="설문 탭" stages={form.draft.stages} {active} prefix="g" onselect={(next) => ((active = next), (openId = ''))} /></div>
<div role="tabpanel" aria-labelledby="g-tab-{stage.id}" class="flex flex-col gap-3">
  <div class="field"><label for="g-tab-name">탭 이름</label><Input id="g-tab-name" class="font-bold" maxlength={200} autocomplete="off" value={stage.name} oninput={(e) => (stage.name = e.currentTarget.value)} /></div>
  <div class="flex flex-wrap gap-2">
    <Button variant="ghost" disabled={form.draft.stages.length >= MAX_TABS} onclick={addTab}><Icon svg={plusIcon} />탭 추가</Button>
    {#if form.draft.stages.length > 1}
      <Button variant="ghost" disabled={at === 0} onclick={() => moveTab(-1)}>탭 앞으로</Button>
      <Button variant="ghost" disabled={at === form.draft.stages.length - 1} onclick={() => moveTab(1)}>탭 뒤로</Button>
      <Button variant="ghost" onclick={() => (stage.questions.length ? tabDialog?.show() : removeTab())}>탭 삭제</Button>
    {/if}
  </div>
  <QuestionList bind:this={questions} bind:openId {stage} except={['photo']} />
</div>

<Dialog bind:this={publishDialog} title="배포할까요?">
  <p>배포하면 질문, 이름 표시, 대상, 기간을 고칠 수 없습니다. 고치려면 새 설문을 만들어야 합니다.</p>
  <p class="font-bold">{form.anonymous ? '익명' : '기명'} · {form.all ? '평가자 모두' : `고른 기수 ${form.cohortIds.length}개`} · {form.opensAt ? koreaTime(fromKorea(form.opensAt)) : '지금'}부터 {form.closesAt ? `${koreaTime(fromKorea(form.closesAt))}까지` : '직접 마감할 때까지'}</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && publish()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">배포하기</Button>
  </form>
</Dialog>
<Dialog bind:this={reloadDialog} title="서버 내용을 불러올까요?">
  <p>내 수정은 버려집니다. 되돌릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && reload()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">불러오기</Button>
  </form>
</Dialog>
<Dialog bind:this={overwriteDialog} title="내 수정으로 덮어쓸까요?">
  <p>다른 곳에서 저장한 내용이 내 내용으로 바뀝니다. 되돌릴 수 없습니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && overwrite()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">덮어쓰기</Button>
  </form>
</Dialog>
<Dialog bind:this={tabDialog} title="이 탭을 삭제할까요?">
  <p>탭 '{stage.name}'의 질문 {stage.questions.length}개도 함께 삭제합니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && removeTab()}>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok" variant="destructive">삭제</Button>
  </form>
</Dialog>
