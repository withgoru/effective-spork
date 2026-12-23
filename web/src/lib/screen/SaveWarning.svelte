<script lang="ts">
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import { slot, stageFor, stageOf, type Survey } from '../survey/schema';
  import { getSurvey, listPhotos, loadAnswers, type Evaluation } from '../storage/db';
  import { stageLabel, STOPS } from '../survey/stages';
  import { status } from '../storage/status.svelte';
  import { discard, parseKey, retry, unsavedAnswers } from './writes';
  import { when } from './time';

  type Props = {
    drafts: Evaluation[];
    /** 저장 못 한 입력을 버렸다. 화면을 저장된 내용으로 되돌려야 한다. */
    ondiscard: (evaluationId?: string, stageId?: string, questionId?: string) => void;
  };
  let { drafts, ondiscard }: Props = $props();

  let dialog: HTMLDialogElement;
  let section = $state<HTMLElement>();
  let asking = $state('');
  let notice = $state('');

  // 평가 ID → 그 평가를 만들 때 저장해 둔 문항 정의와, 저장 못 한 입력까지 덮은 답(정차역 번호·역명에 쓴다)
  let drafted = $state.raw(new Map<string, { survey: Survey; answers: Record<string, unknown> }>());
  $effect(() => {
    if (!status.error) return;
    void status.pending; // 쓰기가 있을 때마다 다시 읽는다
    Promise.all(
      drafts.map(async (d) => {
        const [survey, rows] = await Promise.all([getSurvey(d.surveyId, d.surveyVersion), loadAnswers(d.id)]);
        const answers = { ...Object.fromEntries(rows.map((a) => [slot(a.stageId, a.questionId), a.value])), ...unsavedAnswers(d.id) };
        return survey ? ([d.id, { survey, answers }] as const) : undefined;
      })
    ).then(
      (all) => (drafted = new Map(all.filter((e) => !!e))),
      () => {} // 못 읽으면 문항 ID를 보여준다
    );
  });
  function describe(key: string): string {
    const target = parseKey(key);
    if (target.kind === 'other') return target.name;
    if (target.stageId === STOPS.stageId) return '도중 정차역 목록';
    const draft = drafted.get(target.evaluationId);
    const stage = draft && stageOf(draft.survey, target.stageId);
    const question = stage?.questions.find((q) => q.id === target.questionId);
    const label = stage && question ? `${stageLabel(draft.survey, draft.answers, target.stageId)} · ${question.label}` : target.questionId;
    const started = drafts.find((d) => d.id === target.evaluationId)?.createdAt;
    return `${label}${target.fileName ? ` – 사진 ${target.fileName}` : ''}${started ? ` (${when(started)}에 시작한 평가)` : ''}`;
  }

  async function again(key: string) {
    notice = '';
    const target = parseKey(key);
    // 실패한 뒤에 다른 사진으로 채웠다면 다시 저장해도 5장을 넘기지 않는다
    if (target.kind === 'photo') {
      const definition = drafted.get(target.evaluationId)?.survey;
      const here = (p: { stageId?: string; questionId: string }) =>
        p.questionId === target.questionId && (definition ? stageFor(definition, p.questionId, p.stageId) : (p.stageId ?? target.stageId)) === target.stageId;
      const count = await listPhotos(target.evaluationId).then((all) => all.filter(here).length, () => 0);
      if (count >= 5) return void (notice = '이미 사진이 5장입니다. 저장한 사진을 지우거나 이 사진을 버려 주세요.');
    }
    if (!(await retry(key))) notice = '다시 저장하지 못했습니다.';
    else {
      await tick();
      section?.focus();
    }
  }

  function ask(key: string) {
    asking = key;
    dialog.returnValue = '';
    dialog.showModal();
  }
  async function closed() {
    if (dialog.returnValue !== 'discard') return;
    const target = parseKey(asking);
    discard(asking);
    notice = '';
    await tick();
    if (target.kind === 'other') section?.focus();
    else ondiscard(target.evaluationId, target.stageId, target.questionId);
  }
  /** 머리글의 버튼에서 부른다 */
  export function reveal() {
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start' });
  }
</script>

<!-- 알림 영역은 내용이 생기기 전부터 있어야 읽힌다 -->
<div role="alert" class="contents">
  {#if status.error}<p class="sr-only">저장하지 못했습니다. 앱을 닫지 마세요.</p>{/if}
</div>

{#if status.error}
  <section bind:this={section} class="flex flex-col gap-3 rounded-xl border-4 border-destructive bg-card p-4" aria-labelledby="save-warning-title" tabindex="-1">
    <h2 id="save-warning-title" class="m-0 text-destructive">⚠ 저장하지 못했습니다</h2>
    <p class="m-0 font-bold">앱을 닫지 말고 이 화면을 캡처해 주세요.</p>
    <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each Object.entries(status.failures) as [key, name] (key)}
        <li class="ticket-cut flex flex-col gap-2 pt-3">
          <span class="font-bold">{describe(key)}</span>
          <span class="text-sm">오류: {name}</span>
          <span class="flex flex-wrap gap-2">
            <Button onclick={() => again(key)}>다시 저장<span class="sr-only">: {describe(key)}</span></Button>
            <Button variant="outline" onclick={() => ask(key)}>버리기<span class="sr-only">: {describe(key)}</span></Button>
          </span>
        </li>
      {/each}
    </ul>
    <p class="m-0 font-bold empty:sr-only" role="status">{notice}</p>
  </section>
{/if}

<dialog bind:this={dialog} onclose={closed} aria-labelledby="discard-title" aria-describedby="discard-body"
  class="m-auto max-w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-4 text-foreground">
  <h2 id="discard-title" class="mt-0 text-xl">저장 못 한 내용을 버릴까요?</h2>
  <div id="discard-body">
    <p class="font-bold">{asking ? describe(asking) : ''}</p>
    <p>버리면 마지막으로 저장된 상태로 돌아가며, 되돌릴 수 없습니다.</p>
  </div>
  <form method="dialog" class="flex flex-wrap justify-end gap-2">
    <Button type="submit" variant="destructive" value="discard">버리기</Button>
    <!-- svelte-ignore a11y_autofocus (dialog 지침: 안전한 쪽에 초점) -->
    <Button type="submit" value="keep" autofocus>그대로 두기</Button>
  </form>
</dialog>
