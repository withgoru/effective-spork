<script lang="ts">
  // 대시보드의 그림 하나. 값은 글자로 함께 적고(색·길이에만 기대지 않는다) 표로도 볼 수 있다.
  import type { Chart } from './api';

  let { chart }: { chart: Chart } = $props();
  const uid = $props.id();
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const percent = (value: number, all: number) => Math.round((value / Math.max(1, all)) * 100);
</script>

<figure class="rule m-0" aria-labelledby="{uid}-title">
  <h2 id="{uid}-title" class="m-0">{chart.title}</h2>
  <p class="m-0 mb-2 text-muted-foreground">{chart.note}</p>
  {#if !chart.rows.length}
    <p class="m-0">해당하는 데이터가 없습니다.</p>
  {:else if chart.type === 'bars'}
    {const top = $derived(chart.max ?? Math.max(1, ...chart.rows.map((r) => r.value)))}
    <ul class="m-0 flex list-none flex-col gap-2 p-0" role="list">
      {#each chart.rows as r, i (i)}
        <li class="bar-row">
          <span>{r.label}</span>
          <span class="bar-value">{r.text}{chart.unit}</span>
          <span class="bar-track" aria-hidden="true"><span class="bar" style:inline-size="{(r.value / top) * 100}%"></span></span>
        </li>
      {/each}
    </ul>
  {:else}
    <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
      {#each chart.rows as row, i (i)}
        {const all = $derived(sum(row.counts))}
        <li>
          <span class="font-bold">{row.label}</span>
          <span class="stack" aria-hidden="true">
            {#each row.counts as count, grade (grade)}
              {#if count}<span class="r{grade + 1}" style:flex-grow={count}></span>{/if}
            {/each}
          </span>
          <ul class="grades" role="list">
            {#each chart.scale as name, grade (grade)}
              <li><span class="swatch r{grade + 1}" aria-hidden="true"></span>{name} {percent(row.counts[grade], all)}%</li>
            {/each}
          </ul>
        </li>
      {/each}
    </ul>
  {/if}
  {#if chart.rows.length}
    <details>
      <summary>표로 보기<span class="visually-hidden">: {chart.title}</span></summary>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="table-wrapper" tabindex="0" role="region" aria-label="{chart.title} 표">
        {#if chart.type === 'bars'}
          <table class="plain">
            <caption class="visually-hidden">{chart.title}</caption>
            <thead><tr><th scope="col">항목</th><th scope="col">{chart.valueLabel}</th></tr></thead>
            <tbody>{#each chart.rows as r, i (i)}<tr><th scope="row">{r.label}</th><td>{r.text}{chart.unit}</td></tr>{/each}</tbody>
          </table>
        {:else}
          <table>
            <caption class="visually-hidden">{chart.title}(건수)</caption>
            <thead><tr><th scope="col">단계</th>{#each chart.scale as name (name)}<th scope="col">{name}</th>{/each}<th scope="col">점검불가</th></tr></thead>
            <tbody>{#each chart.rows as row, i (i)}<tr><th scope="row">{row.label}</th>{#each row.counts as count, grade (grade)}<td>{count}</td>{/each}<td>{row.na}</td></tr>{/each}</tbody>
          </table>
        {/if}
      </div>
    </details>
  {/if}
</figure>
