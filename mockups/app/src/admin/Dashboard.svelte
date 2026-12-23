<script>
  import { Button } from '$lib/components/ui/button';
  import Heading from '$lib/components/app/Heading.svelte';
  import { evaluations, statuses, open } from './data.svelte.js';
  const count = (s) => evaluations.filter((e) => e.status === s).length;
</script>

<Heading>제8기 현황</Heading>
<dl class="fields m-0">
  {#each statuses as s}
    <div class="panel"><dt>{s === '제출' ? '검토할 평가' : s}</dt><dd class="m-0 text-2xl font-bold">{count(s)}건</dd></div>
  {/each}
  <div class="panel"><dt>참여한 평가자</dt><dd class="m-0 text-2xl font-bold">{new Set(evaluations.map((e) => e.who)).size}명</dd></div>
</dl>

<section class="panel" aria-labelledby="todo">
  <h2 id="todo" class="mt-0">검토할 평가</h2>
  <ul class="m-0 flex list-none flex-col gap-2 p-0" role="list">
    {#each evaluations.filter((e) => e.status === '제출') as e (e.id)}
      <li class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--silver)] pb-2">
        <span>{e.date} {e.who} · {e.train} · {e.leg}{#each e.flags as f} · <strong>⚠ {f}</strong>{/each}</span>
        <Button variant="outline" onclick={() => open(e.id)}>검토<span class="visually-hidden"> {e.date} {e.who}</span></Button>
      </li>
    {:else}
      <li>검토할 평가가 없습니다.</li>
    {/each}
  </ul>
</section>

<section class="panel" aria-labelledby="low">
  <h2 id="low" class="mt-0">낮은 평가(미흡 이하)</h2>
  <ul class="m-0 pl-5">
    {#each evaluations.filter((e) => e.low && e.status !== '불인정') as e (e.id)}
      <li>{e.date} {e.train}: {e.low}개 문항</li>
    {/each}
  </ul>
</section>
