<script>
  // 등급 분포: 방향이 있는 값이므로 diverging 색(빨강–회색–파랑)
  import { scale, NA } from '$lib/data.js';
  let { rows } = $props(); // [{ label, counts: [점검불가, 1..5] }]
  const pct = (row, i) => Math.round((row.counts[i] / Math.max(1, row.counts.slice(1).reduce((a, b) => a + b, 0))) * 100);
</script>

<figure class="panel m-0" aria-labelledby="dist-title">
  <h2 id="dist-title" class="mt-0 text-lg">단계별 평가 등급 분포</h2>
  <p class="m-0 mb-2 text-muted-foreground">점검불가를 뺀 비율입니다.</p>
  <ul class="m-0 flex list-none flex-wrap gap-3 p-0" role="list">
    {#each scale as name, i}<li class="flex items-center gap-1"><span class="swatch r{i + 1}" aria-hidden="true"></span>{name}</li>{/each}
  </ul>
  <ul class="m-0 mt-2 flex list-none flex-col gap-3 p-0" role="list">
    {#each rows as row (row.label)}
      <li>
        <span>{row.label}</span>
        <span class="stack" aria-hidden="true">
          {#each scale as name, i}
            {#if row.counts[i + 1]}<span class="seg r{i + 1}" style="flex-grow: {row.counts[i + 1]}"><span class="tip">{name} {pct(row, i + 1)}%</span></span>{/if}
          {/each}
        </span>
        <span class="text-muted-foreground">우수 이상 {pct(row, 4) + pct(row, 5)}% · 미흡 이하 {pct(row, 1) + pct(row, 2)}%</span>
      </li>
    {/each}
  </ul>
  <details>
    <summary>표로 보기</summary>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="table-wrapper" tabindex="0" role="region" aria-label="등급 분포 표">
      <table>
        <caption class="visually-hidden">단계별 등급 건수</caption>
        <thead><tr><th scope="col">단계</th>{#each scale as name}<th scope="col">{name}</th>{/each}<th scope="col">{NA}</th></tr></thead>
        <tbody>{#each rows as row (row.label)}<tr><th scope="row">{row.label}</th>{#each scale as _, i}<td>{row.counts[i + 1]}</td>{/each}<td>{row.counts[0]}</td></tr>{/each}</tbody>
      </table>
    </div>
  </details>
</figure>
