<script lang="ts">
  // 처음 화면: 답할 설문이 있으면 알린다
  import pageIcon from 'iconoir/icons/regular/page-edit.svg?raw';
  import { session } from '../account/state.svelte';
  import Fresh from '../talk/Fresh.svelte';
  import { live } from '../talk/live.svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { fetchSurveys, surveyList } from './store';

  const list = live(() => surveyList);
  const evaluator = $derived(!!session.account?.userId && session.account.role === 'evaluator');
  const waiting = $derived(evaluator ? (list.value ?? []).filter((s) => !s.answered && !s.closed) : []);
</script>

{#if evaluator}<Fresh fetch={fetchSurveys} quiet />{/if}

{#if waiting.length}
  <section class="rule flex flex-col gap-2" aria-labelledby="surveys-title">
    <h2 id="surveys-title" class="with-icon m-0"><Icon svg={pageIcon} />답할 설문 {waiting.length}건</h2>
    <p class="m-0">{waiting[0].title}</p>
    <Button size="lg" variant="outline" class="w-full" href={waiting.length === 1 ? `#surveys/${waiting[0].id}` : '#surveys'}>설문 답하기</Button>
  </section>
{/if}
