<script lang="ts">
  // 배포본을 기수에 지정한다. 새 평가에만 쓰이고, 이미 만든 평가는 처음 버전 그대로다.
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import { NativeSelect } from '../ui/native-select';
  import { call, cohortNames, cohorts, explain, surveys, type Cohort, type SurveySummary } from './api';
  import Dialog from './Dialog.svelte';
  import Problem from './Problem.svelte';
  import { announcer } from './ui.svelte';

  let { surveyId, title, versions }: { surveyId: string; title: string; versions: { version: number }[] } = $props();
  let groups = $state.raw<Cohort[]>([]);
  let names = $state.raw(new Map<string, string>());
  let error = $state(''), busy = $state(false);
  let cohortId = $state(''), picked = $state(0);
  let dialog = $state<Dialog>();
  const version = $derived(picked || (versions.at(-1)?.version ?? 0));
  const cohort = $derived(groups.find((c) => c.id === cohortId));
  const open = $derived(groups.filter((c) => c.status !== 'ended'));

  async function load() {
    const [g, s] = await Promise.all([cohorts(), surveys()]);
    [groups, names] = [g.reverse(), new Map(s.map((x: SurveySummary) => [x.id, x.title]))];
  }
  onMount(() => void load().catch((e) => (error = explain(e))));

  const current = (c: Cohort) => (c.survey ? `${names.get(c.survey.surveyId) ?? '다른 설문'} 버전 ${c.survey.version}` : '지정 없음(앱에 담긴 설문)');

  async function assign() {
    if (busy || !cohort) return;
    busy = true;
    error = '';
    const name = cohort.name;
    try {
      await call('PUT', `/cohorts/${cohort.id}/survey`, { surveyId, version });
      await load();
      announcer.say(`${name}에 지정했습니다.`);
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="rule flex flex-col gap-3" aria-labelledby="assign-title">
  <h2 id="assign-title" class="m-0">기수에 지정</h2>
  <Problem text={error} />
  <ul class="m-0 list-none p-0" role="list">
    {#each open as c (c.id)}<li class="border-b border-[var(--silver)] py-1"><strong>{c.name}</strong> ({cohortNames[c.status]}): {current(c)}</li>{:else}<li>진행 중인 기수가 없습니다.</li>{/each}
  </ul>
  {#if !versions.length}
    <p class="m-0">배포한 뒤에 지정할 수 있습니다.</p>
  {:else if open.length}
    <form class="flex flex-wrap items-end gap-2" onsubmit={(e) => { e.preventDefault(); if (cohort) dialog?.show(); }}>
      <div class="field grow"><label for="a-cohort">기수</label>
        <NativeSelect id="a-cohort" required value={cohortId} onchange={(e) => (cohortId = e.currentTarget.value)}>
          <option value="">골라 주세요</option>{#each open as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </NativeSelect></div>
      <div class="field"><label for="a-version">버전</label>
        <NativeSelect id="a-version" value={version} onchange={(e) => (picked = Number(e.currentTarget.value))}>
          {#each versions as v (v.version)}<option value={v.version}>버전 {v.version}</option>{/each}
        </NativeSelect></div>
      <Button type="submit" variant="outline" aria-disabled={busy}>지정</Button>
    </form>
  {/if}
</section>

<Dialog bind:this={dialog} title="{cohort?.name}에 지정할까요?">
  <p>지정하면 {cohort?.name}의 평가자가 새로 만드는 평가에 '{title}' 버전 {version}을 씁니다. 이미 만든 평가는 처음 버전 그대로입니다.</p>
  <form method="dialog" class="actions" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && assign()}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">지정하기</Button>
  </form>
</Dialog>
