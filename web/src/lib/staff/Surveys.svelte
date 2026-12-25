<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import { Input } from '../ui/input';
  import { cohorts, createSurvey, explain, surveys, type Cohort, type SurveySummary } from './api';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  let list = $state.raw<SurveySummary[]>();
  let groups = $state.raw<Cohort[]>([]);
  let error = $state(''), title = $state('');
  let busy = $state(false);
  let opener: HTMLAnchorElement;

  const load = async () => ([list, groups] = await Promise.all([surveys(), cohorts()]));
  onMount(() => void load().catch((e) => (error = explain(e))));

  async function create(body: Parameters<typeof createSurvey>[0], done: string) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const made = await createSurvey(body);
      announcer.say(done);
      // 만든 설문의 편집 화면으로 간다(Shell이 링크를 따라간다)
      opener.setAttribute('href', `#survey/${made.id}`);
      opener.click();
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
  const copy = (s: SurveySummary) => create({ title: `${s.title} 사본`.slice(0, 200), copyFrom: { id: s.id, version: s.latestVersion! } }, '복사했습니다.');
  const status = (s: SurveySummary) => (s.latestVersion === null ? '배포 안 함' : `배포 버전 ${s.latestVersion}${s.rev !== s.publishedRev ? ' · 배포 안 한 수정 있음' : ''}`);
  const used = (id: string) => groups.filter((c) => c.status !== 'ended' && c.survey?.surveyId === id).map((c) => `${c.name}(버전 ${c.survey!.version})`);
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>설문</h1>
<p class="m-0">여기는 평가에 쓰는 설문입니다. 평가와 별개로 한 번 묻는 것은 일반 설문에서 만듭니다.</p>
<Button variant="outline" href="#general" class="self-start">일반 설문</Button>
<Problem text={error} />
<a bind:this={opener} href="#surveys" hidden>만든 설문 열기</a>

<form class="rule flex flex-col gap-3" aria-label="새 설문 만들기" onsubmit={(e) => { e.preventDefault(); if (title.trim()) create({ title: title.trim() }, '새 설문을 만들었습니다.'); }}>
  <h2 class="m-0 text-lg">빈 양식으로 만들기</h2>
  <div class="field"><label for="s-title">설문 제목 (필수)</label><Input id="s-title" required maxlength={200} autocomplete="off" value={title} oninput={(e) => (title = e.currentTarget.value)} /></div>
  <Button type="submit" class="self-start" aria-disabled={busy}>만들기</Button>
</form>

{#if list}
  <ul class="m-0 list-none p-0" role="list">
    {#each list as s (s.id)}
      <li class="rule flex flex-wrap items-center justify-between gap-2 pb-4">
        <div class="min-w-0">
          <h2 class="m-0 text-lg">{s.title || '제목 없는 설문'}</h2>
          <p class="m-0">{status(s)}{used(s.id).length ? ` · 사용: ${used(s.id).join(', ')}` : ''}</p>
        </div>
        <div class="flex gap-2">
          <Button href="#survey/{s.id}" variant="outline">편집<span class="visually-hidden">: {s.title}</span></Button>
          {#if s.latestVersion !== null}<Button variant="outline" aria-disabled={busy} onclick={() => copy(s)}>복사<span class="visually-hidden">: {s.title}</span></Button>{/if}
        </div>
      </li>
    {:else}
      <li>아직 설문이 없습니다.</li>
    {/each}
  </ul>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}
