<script lang="ts">
  // 평가자의 일반 설문 목록
  import checkIcon from 'iconoir/icons/regular/check.svg?raw';
  import chevron from 'iconoir/icons/regular/nav-arrow-right.svg?raw';
  import { startHere } from '../staff/ui.svelte';
  import Fresh from '../talk/Fresh.svelte';
  import { live } from '../talk/live.svelte';
  import { shortTime } from '../talk/store';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { cleared, fetchSurveys, locals, surveyList, type Brief } from './store';

  const list = live(() => surveyList);
  const written = live(() => locals);
  const wiped = live(() => cleared);
  function status(s: Brief): string {
    const record = written.value?.find((l) => l.id === s.id);
    if (record?.submit) return '휴대폰에 저장됨 · 아직 제출되지 않았습니다';
    if (record?.error) return '제출하지 못했습니다';
    if (s.answered) return wiped.value?.includes(s.id) ? '다른 휴대폰에서 제출했습니다. 여기 쓰던 답은 지웠습니다' : '제출했습니다';
    if (s.closed) return '마감 · 답하지 않음';
    const until = s.closesAt ? ` · ${shortTime(s.closesAt)} 마감` : '';
    return (record ? '쓰는 중' : '답하지 않음') + until;
  }
  const open = (s: Brief) => !s.answered && !s.closed;
  const sorted = $derived([...(list.value ?? [])].sort((a, b) => Number(open(b)) - Number(open(a))));
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>설문</h1>
<Fresh fetch={fetchSurveys} />
<ul class="m-0 flex list-none flex-col border-t border-[var(--silver)] p-0" role="list">
  {#each sorted as s (s.id)}
    <li>
      <Button variant="row" size="lg" href="#surveys/{s.id}">
        <span class="flex min-w-0 flex-col">
          <span class="text-lg">{s.title}</span>
          <span class={['with-icon text-sm', open(s) ? 'font-bold' : 'font-normal text-muted-foreground']}>
            {#if s.answered}<Icon svg={checkIcon} />{/if}<span>{s.anonymous ? '익명' : '기명'} · {status(s)}</span>
          </span>
        </span>
        <Icon svg={chevron} />
      </Button>
    </li>
  {:else}
    <li class="py-3">받은 설문이 없습니다.</li>
  {/each}
</ul>
