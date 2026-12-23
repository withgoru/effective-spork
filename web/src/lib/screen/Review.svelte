<script lang="ts">
  // 검수: 빠진 필수 항목을 보여 주거나, 모두 채웠으면 답을 요약한다. 저장 방식은 모른다.
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import { slot, type Survey } from '../survey/schema';
  import { missingItems } from '../survey/stages';
  import { summarize } from '../survey/summary';

  type Props = {
    survey: Survey;
    /** slot(stageId, questionId) → 값 */
    answers: Record<string, unknown>;
    /** 지우지 않은 사진 */
    photos: readonly { stageId?: string; questionId: string }[];
    /** 빠진 문항으로 간다. stageId는 인스턴스 ID다. */
    onfix: (stageId: string, questionId: string) => void;
    /** 확인창에서 검수 완료를 골랐다 */
    oncomplete?: () => void;
    /** 저장이 끝나지 않았거나(pending) 실패했으면(failed) 검수를 마칠 수 없다 */
    unsaved?: 'pending' | 'failed';
    /** 저장에 실패한 문항의 slot(stageId, questionId) */
    failed?: ReadonlySet<string>;
    /** 서버로 보내는 빌드인가. 안내 문구만 달라진다. */
    sends?: boolean;
  };
  let { survey, answers, photos, onfix, oncomplete, unsaved, failed = new Set(), sends = false }: Props = $props();

  const missing = $derived(missingItems(survey, answers, photos));
  // 입력했지만 저장하지 못한 것은 안 적은 것과 구분한다
  const lost = $derived(missing.filter((m) => failed.has(slot(m.stageId, m.questionId))).length);
  const stages = $derived(missing.length ? [] : summarize(survey, answers, photos));

  const uid = $props.id();
  let dialog: HTMLDialogElement;
  let status = $state<HTMLElement>();
  let done = $state(false);

  // 화면이 바뀌었음을 알리도록 제목에서 시작한다
  const start = (heading: HTMLElement) => heading.focus();

  async function closed() {
    if (dialog.returnValue !== 'done' || unsaved) return;
    done = true;
    await tick();
    status?.focus(); // 누른 버튼이 사라지므로 결과 문장으로 옮긴다
    oncomplete?.();
  }
</script>

<section class="flex flex-col gap-4" aria-labelledby="{uid}-title">
  <h2 id="{uid}-title" class="m-0" tabindex="-1" {@attach start}>검수</h2>

  {#if missing.length}
    {#if lost}<p class="m-0 font-bold text-destructive">⚠ 저장하지 못한 필수 항목 {lost}개 · 위의 저장 경고에서 다시 저장해 주세요.</p>{/if}
    {#if missing.length > lost}<p class="m-0 font-bold">⚠ 빠진 필수 항목 {missing.length - lost}개</p>{/if}
    <p class="m-0">항목을 누르면 그 자리로 갑니다.</p>
    <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each missing as item (slot(item.stageId, item.questionId))}
        <li>
          <Button variant="outline" size="lg" class="w-full flex-col items-start gap-0 text-left" onclick={() => onfix(item.stageId, item.questionId)}>
            <span class="text-sm font-normal">{item.stageName}</span>
            <span>{item.label}</span>
            {#if failed.has(slot(item.stageId, item.questionId))}<span class="text-sm font-bold text-destructive">⚠ 저장하지 못함</span>
            {:else if item.problem === 'reason'}<span class="text-sm font-normal">점검하지 못한 이유를 적어 주세요</span>{/if}
          </Button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="m-0 font-bold">✓ 필수 항목을 모두 채웠습니다. 아래 내용을 확인해 주세요.</p>
    {#each stages as stage (stage.id)}
      <div class="rounded-xl border border-border bg-card p-4">
        <h3 class="m-0">{stage.name}</h3>
        <dl class="m-0">
          {#each stage.rows as row (row.key)}
            <dt class="mt-3 text-muted-foreground">{row.label}</dt>
            <dd class="m-0 font-bold whitespace-pre-wrap">{row.text}</dd>
          {/each}
        </dl>
      </div>
    {/each}
    <p class="m-0 font-bold empty:sr-only" role="status">
      {#if unsaved === 'failed'}저장하지 못한 내용이 있어 검수를 마칠 수 없습니다. 위의 저장 경고를 확인해 주세요.{:else if unsaved}저장하고 있습니다. 저장이 끝나면 검수를 마칠 수 있습니다.{/if}
    </p>
    {#if done}
      <p class="m-0 rounded-xl border-4 border-primary p-4 font-bold" tabindex="-1" bind:this={status}>✓ 검수를 마쳤습니다 (시험판). {sends ? '정식 제출은 아닙니다.' : '서버로 보낸 것은 없습니다.'}</p>
    {:else}
      <Button size="lg" aria-haspopup="dialog" disabled={!!unsaved} onclick={() => ((dialog.returnValue = ''), dialog.showModal())}>검수 완료(시험판)</Button>
    {/if}
  {/if}
</section>

<dialog bind:this={dialog} onclose={closed} aria-labelledby="{uid}-confirm-title" aria-describedby="{uid}-confirm-text"
  class="m-auto w-[min(22rem,calc(100%-2rem))] rounded-xl border border-border bg-card p-4 text-foreground">
  <h1 id="{uid}-confirm-title" class="mt-0 text-xl">검수를 마칠까요?</h1>
  <p id="{uid}-confirm-text">{#if sends}시험판이라 <strong>정식 제출은 아닙니다</strong>. 저장한 내용은 검수와 상관없이 개발용 서버로 보냅니다.{:else}시험판이라 <strong>어떤 서버로도 보내지 않습니다</strong>. 내용은 이 기기에만 남습니다.{/if}</p>
  <form method="dialog" class="flex flex-col gap-3">
    <Button type="submit" size="lg" value="done">검수 완료</Button>
    <!-- svelte-ignore a11y_autofocus (dialog 지침: 안전한 쪽에 초점) -->
    <Button type="submit" size="lg" variant="outline" value="back" autofocus>더 확인하기</Button>
  </form>
</dialog>
