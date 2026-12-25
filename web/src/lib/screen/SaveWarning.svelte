<script lang="ts">
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { findQuestion, stageFor, type Survey } from '../survey/schema';
  import { getBlank, getSurvey, listPhotos, type Evaluation } from '../storage/db';
  import type { Ticket } from '../survey/ticket';
  import { status } from '../storage/status.svelte';
  import { discard, parseKey, retry } from './writes';
  import { evaluationName } from './time';

  type Props = {
    drafts: (Evaluation & { ticket?: Ticket })[];
    /** 저장 못 한 입력을 버렸다. 화면을 저장된 내용으로 되돌려야 한다. */
    ondiscard: (evaluationId?: string, stageId?: string, questionId?: string) => void;
  };
  let { drafts, ondiscard }: Props = $props();

  let dialog: HTMLDialogElement;
  let section = $state<HTMLElement>();
  let asking = $state('');
  let notice = $state('');

  // 평가 ID → 그 평가를 만들 때 저장해 둔 문항 정의
  let definitions = $state.raw(new Map<string, Survey>());
  $effect(() => {
    if (!status.error) return;
    const listed = drafts.map(async (d) => [d.id, await getSurvey(d.surveyId, d.surveyVersion)] as const);
    // 첫 입력을 저장하지 못한 새 평가는 목록에 없다
    Promise.all([getBlank().then((b) => [b?.id ?? '', b?.survey] as const), ...listed]).then(
      (all) => (definitions = new Map(all.filter((e): e is [string, Survey] => !!e[1]))),
      () => {} // 못 읽으면 문항 ID를 보여준다
    );
  });
  function describe(key: string): string {
    const target = parseKey(key);
    if (target.kind === 'other') return target.name;
    const definition = definitions.get(target.evaluationId);
    const found = definition && findQuestion(definition, target.stageId, target.questionId);
    const label = found ? `${found.stage.name} · ${found.question.label}` : target.questionId;
    const draft = drafts.find((d) => d.id === target.evaluationId);
    return `${label}${target.fileName ? ` – 사진 ${target.fileName}` : ''}${draft ? ` (${evaluationName(draft.ticket, draft.createdAt)} 평가)` : ''}`;
  }

  async function again(key: string) {
    notice = '';
    const target = parseKey(key);
    // 실패한 뒤에 다른 사진으로 채웠다면 다시 저장해도 5장을 넘기지 않는다
    if (target.kind === 'photo') {
      const definition = definitions.get(target.evaluationId);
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
  <section bind:this={section} class="rule-danger flex flex-col gap-3" aria-labelledby="save-warning-title" tabindex="-1">
    <h2 id="save-warning-title" class="with-icon m-0 text-destructive"><Icon svg={warningIcon} />저장하지 못했습니다</h2>
    <p class="m-0 font-bold">앱을 닫지 말고 이 화면을 캡처해 주세요.</p>
    <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each Object.entries(status.failures) as [key, name] (key)}
        <li class="rule flex flex-col gap-2">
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
  class="sheet">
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
