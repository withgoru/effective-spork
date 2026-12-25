<script lang="ts" module>
  // 다른 화면에 다녀와도 고른 기수가 남는다
  let chosen = '';
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import { NativeSelect } from '../ui/native-select';
  import { call, cohorts as loadCohorts, explain, type Cohort, type Dashboard } from './api';
  import Chart from './Chart.svelte';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  let cohortId = $state(chosen);
  let cohorts = $state.raw<Cohort[]>([]);
  let data = $state.raw<Dashboard>();
  let shown = $state('');
  let error = $state('');
  let latest = 0;

  const nameOf = (id: string) => (id ? (cohorts.find((c) => c.id === id)?.name ?? '') : '전체 기수');

  async function load() {
    const wanted = cohortId, mine = ++latest;
    error = '';
    try {
      const next = await call<Dashboard>('GET', `/review/dashboard${wanted ? `?cohortId=${wanted}` : ''}`);
      if (mine !== latest) return false;
      data = next;
      shown = chosen = wanted;
      return true;
    } catch (e) {
      if (mine === latest) error = explain(e);
      return false;
    }
  }
  async function show(event: SubmitEvent) {
    event.preventDefault();
    if (await load()) announcer.say(`${nameOf(shown)} 데이터를 표시합니다.`);
  }
  onMount(() => {
    loadCohorts().then((c) => (cohorts = c), (e) => (error = explain(e)));
    void load();
  });
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>대시보드</h1>
<form class="flex flex-wrap items-end gap-3" onsubmit={show}>
  <div class="field"><label for="d-cohort">기수</label>
    <NativeSelect id="d-cohort" value={cohortId} onchange={(e) => (cohortId = e.currentTarget.value)}>
      <option value="">전체</option>{#each cohorts as c (c.id)}<option value={c.id} selected={c.id === cohortId}>{c.name}</option>{/each}
    </NativeSelect></div>
  <Button type="submit">보기</Button>
</form>
<Problem text={error} />

{#if data}
  <p class="m-0 text-muted-foreground"><strong>{nameOf(shown)}</strong> · {data.summary} 자세한 기준은 아래 '세는 법'에 있습니다.</p>
  <dl class="tiles">
    {#each data.tiles as tile (tile.id)}
      <div class="rule"><dt class="text-muted-foreground">{tile.label}</dt><dd>{tile.value}</dd></div>
    {/each}
  </dl>

  <div class="charts">
    {#each data.charts as chart (chart.id)}<Chart {chart} />{/each}
  </div>

  <section class="rule" aria-labelledby="d-pending">
    <h2 id="d-pending" class="m-0">검토 대기 {data.pending.count}건</h2>
    <ul class="m-0 list-none p-0" role="list">
      {#each data.pending.rows as r (r.id)}
        {const day = $derived(r.inspectedAt?.slice(0, 10) ?? '날짜 없음')}
        <li class="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{day} {r.ownerName ?? '알 수 없음'} · {[r.trainType, r.trainNumber].filter(Boolean).join(' ')} · {r.from ?? '?'} → {r.to ?? '?'}</span>
          <Button variant="outline" href="#detail/{r.id}">검토<span class="visually-hidden">: {day} {r.ownerName}</span></Button>
        </li>
      {:else}
        <li class="py-2">검토할 평가가 없습니다.</li>
      {/each}
    </ul>
    <Button variant="outline" href="#list" class="mt-2">평가 목록 전체 보기</Button>
  </section>

  <section class="rule" aria-labelledby="d-rules">
    <h2 id="d-rules" class="m-0">세는 법</h2>
    <ul class="mb-0 list-disc ps-5">
      {#each data.rules as rule (rule)}<li>{rule}</li>{/each}
    </ul>
  </section>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}
