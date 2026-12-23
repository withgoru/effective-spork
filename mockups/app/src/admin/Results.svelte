<script>
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import BarChart from './BarChart.svelte';
  import { results, hidden, view } from './results.svelte.js';
  const r = $derived(results.find((x) => x.id === view.id));
  const rows = (q) => q.counts.map(([label, n]) => ({ label, value: n, text: `${n}명 (${Math.round((n / r.answered) * 100)}%)` }));
</script>

<a href="#surveys" class="inline-flex min-h-12 items-center gap-2 self-start"><Icon name="arrow-left" />설문 목록</a>
<Heading>설문 결과: {r.title}</Heading>
<p class="m-0">{r.anonymous ? '익명' : '실명'} · {r.closed ? '마감' : '진행 중'} ({r.deadline}) · 응답 <strong>{r.answered}명</strong> / 대상 {r.invited}명</p>

{#if hidden(r)}
  <p class="panel m-0 flex gap-2 font-bold"><Icon name="info-circle" />{hidden(r)}</p>
{:else}
  <div class="results flex flex-col gap-4">
  {#each r.questions as q, i}
    {#if q.type === 'choice'}
      <BarChart id="r-{i}" title={q.title} rows={rows(q)} max={r.answered} valueLabel="응답" />
      {#if q.by}
        <div class="panel">
          <table class="plain w-full text-start">
            <caption class="text-start">응답자별 답</caption>
            <thead><tr><th scope="col">이름</th><th scope="col">답</th></tr></thead>
            <tbody>{#each q.by as [who, answer]}<tr><th scope="row">{who}</th><td>{answer}</td></tr>{/each}</tbody>
          </table>
        </div>
      {/if}
    {:else}
      <section class="panel" aria-labelledby="r-{i}">
        <h2 id="r-{i}" class="mt-0 text-lg">{q.title} <span class="font-normal">({q.answers.length}건, 순서는 섞여 있습니다)</span></h2>
        <ul class="m-0 flex flex-col gap-2 pl-5">{#each q.answers as a}<li>{a}</li>{/each}</ul>
      </section>
    {/if}
  {/each}
  </div>
{/if}
