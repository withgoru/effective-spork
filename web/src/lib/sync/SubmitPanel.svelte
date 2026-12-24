<script lang="ts">
  // 검수 화면 아래의 제출. 상태는 저장소에서 읽은 것만 보여준다.
  import { tick } from 'svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import checkIcon from 'iconoir/icons/regular/check.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { findQuestion, type Survey } from '../survey/schema';
  import { when } from '../screen/time';
  import { run } from './scheduler';
  import { link, submissionOf, sync } from './state.svelte';
  import { reviewText } from './review';
  import { requestSubmit } from './submit';

  type Props = {
    evaluationId: string;
    survey: Survey;
    /** 빠진 필수 항목이 없다 */
    complete: boolean;
    /** 저장 중이거나 저장하지 못한 것이 있다 */
    unsaved: boolean;
  };
  let { evaluationId, survey, complete, unsaved }: Props = $props();

  const uid = $props.id();
  let heading: HTMLHeadingElement;
  let busy = $state(false);
  let error = $state('');
  const current = $derived(submissionOf(evaluationId));
  const mismatch = $derived(current.state === 'failed' && current.code === 'revision_mismatch');
  const listed = $derived(mismatch || (current.state === 'failed' && current.code === 'missing_required'));
  const review = $derived(sync.value?.reviews.get(evaluationId));

  const reasons: Record<string, string> = {
    changed: '제출을 누른 뒤에 답이나 사진을 고쳐 보내지 않았습니다. 내용을 확인하고 다시 제출해 주세요.',
    revision_mismatch: '서버의 답이 휴대폰과 달라 제출하지 못했습니다. 다른 기기에서 고쳤을 수 있습니다. 아래 문항을 확인해 주세요. 다시 제출하면 이 휴대폰의 답이 적용되고, 서버의 답도 보관됩니다.',
    missing_photo: '서버에 없는 사진이 있어 제출하지 못했습니다. 다른 기기에서 지웠을 수 있습니다. 그 사진을 지우고 다시 넣은 뒤 제출해 주세요.',
    server_lost: '서버에 이전 제출이 남아 있지 않습니다. 다시 제출해 주세요.',
    evaluation_deleted: '서버에서 삭제된 평가라 제출할 수 없습니다. 내용은 휴대폰에 남아 있습니다.',
    missing_required: '빠졌거나 잘못 적은 항목이 있습니다. 아래 문항을 고친 뒤 다시 제출해 주세요.',
    definition_too_large: '설문이 너무 커서 서버가 받지 않았습니다. 관리자에게 알려 주세요. 내용은 휴대폰에 남아 있습니다.',
    evaluation_reviewed: '확정·불인정이 끝난 평가라 새로 제출할 수 없습니다. 고친 내용은 휴대폰에 남아 있습니다.',
    account_inactive_new_content: '계정이 비활성화된 뒤에 쓴 내용이라 받지 않았습니다. 운영자에게 알려 주세요. 내용은 휴대폰에 남아 있습니다.'
  };
  const text = $derived(
    current.state === 'queued'
      ? current.blocked ? '제출 대기 · 보내지 못한 내용이 있어 제출하지 못하고 있습니다. 아래 전송 안내를 확인해 주세요.'
      : link.error === 'login' ? '제출 대기 · 휴대폰에 저장했습니다. 다시 로그인하면 보냅니다.'
      : link.error === 'offline' ? '제출 대기 · 휴대폰에 저장했습니다. 인터넷이 연결되면 보냅니다.'
      : link.error ? '제출 대기 · 휴대폰에 저장했습니다. 서버에 연결하지 못해 잠시 뒤 다시 보냅니다.'
      : '제출 대기 · 보내는 중입니다.'
    : current.state === 'done' ? `제출 완료 · ${when(current.receivedAt!)}에 서버가 받았습니다.`
    : current.unsaved ? '제출 후 수정됨 · 고친 내용을 휴대폰에 저장하지 못했고, 제출되지도 않았습니다. 저장 경고를 확인해 주세요.'
    : current.state === 'changed' ? '제출 후 수정됨 · 고친 내용은 아직 제출하지 않았습니다.'
    : current.state === 'failed' ? `제출하지 못했습니다. ${reasons[current.code!] ?? `서버가 받지 않았습니다. (${current.code})`}`
    : '아직 제출하지 않았습니다.'
  );
  const icon = $derived(current.state === 'done' ? checkIcon : current.state === 'failed' && !current.unsaved ? warningIcon : '');
  const label = (s: { stageId: string; questionId: string }) => {
    const found = findQuestion(survey, s.stageId, s.questionId);
    return found ? `${found.stage.name} · ${found.question.label}` : s.questionId;
  };
  const offered = $derived(complete && !review && current.state !== 'queued' && current.state !== 'done' && current.code !== 'evaluation_deleted');

  async function submit() {
    if (busy || unsaved) return;
    busy = true;
    error = '';
    try {
      await requestSubmit(evaluationId);
      await tick();
      heading.focus(); // 누른 버튼이 사라진다
      void run();
    } catch (e) {
      error = `휴대폰에 저장하지 못했습니다. 다시 눌러 주세요. (${e instanceof Error ? e.name : e})`;
    } finally {
      busy = false;
    }
  }
</script>

<section class="rule flex flex-col gap-3" aria-labelledby="{uid}-title">
  <h2 id="{uid}-title" class="m-0" tabindex="-1" bind:this={heading}>제출</h2>
  <p class="with-icon m-0 font-bold" role="status">{#if icon}<Icon svg={icon} />{/if}{text}</p>
  {#if current.state === 'queued'}
    <p class="m-0">'제출 완료'가 보이기 전에는 제출된 것이 아닙니다. 앱을 닫아 두면 보내지 못합니다.</p>
  {:else if current.state !== 'done' && current.receivedAt}
    <p class="m-0">이전 제출은 {when(current.receivedAt)}에 서버가 받았습니다.</p>
  {/if}
  {#if listed && current.slots?.length}
    <ul class="m-0">
      {#each current.slots as s (`${s.stageId}:${s.questionId}`)}<li>{label(s)}</li>{/each}
    </ul>
  {/if}
  {#if review}<p class="rule m-0 font-bold">{reviewText(review)}</p>{/if}
  {#if error}<p class="m-0 font-bold text-destructive" role="alert">{error}</p>{/if}
  {#if !complete}
    <p class="m-0">위의 항목을 고치면 제출할 수 있습니다.</p>
  {:else if offered}
    {#if unsaved}<p class="m-0" id="{uid}-unsaved">저장이 끝나야 제출할 수 있습니다.</p>{/if}
    <Button size="lg" class="h-auto min-h-12 py-2 whitespace-normal" aria-disabled={busy || unsaved} aria-describedby={unsaved ? `${uid}-unsaved` : undefined} onclick={submit}>
      {mismatch ? '이 휴대폰의 답으로 다시 제출' : current.state === 'none' ? '제출' : '다시 제출'}
    </Button>
  {/if}
  <p class="m-0 text-sm">시험판입니다. 개발용 서버에 제출하며 <strong>정식 제출은 아닙니다</strong>.</p>
</section>
