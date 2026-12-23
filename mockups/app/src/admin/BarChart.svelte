<script>
  // 가로 막대: 값은 막대 옆에 글자로 직접 표시하고, 표로도 볼 수 있다.
  let { id, title, note = '', rows, max, unit = '', valueLabel } = $props();
  const top = $derived(max ?? Math.max(1, ...rows.map((r) => r.value)));
</script>

<figure class="panel m-0" aria-labelledby={id}>
  <h2 {id} class="mt-0 text-lg">{title}</h2>
  {#if note}<p class="m-0 mb-2 text-muted-foreground">{note}</p>{/if}
  <ul class="m-0 flex list-none flex-col gap-2 p-0" role="list">
    {#each rows as r (r.label)}
      <li class="bar-row">
        <span>{r.label}</span>
        <span class="bar-track" aria-hidden="true"><span class="bar" style="inline-size: {(r.value / top) * 100}%"></span></span>
        <span class="bar-value">{r.text ?? r.value}{unit}</span>
      </li>
    {/each}
  </ul>
  <details>
    <summary>표로 보기</summary>
    <table class="plain">
      <caption class="visually-hidden">{title}</caption>
      <thead><tr><th scope="col">항목</th><th scope="col">{valueLabel}</th></tr></thead>
      <tbody>{#each rows as r (r.label)}<tr><th scope="row">{r.label}</th><td>{r.text ?? r.value}{unit}</td></tr>{/each}</tbody>
    </table>
  </details>
</figure>
