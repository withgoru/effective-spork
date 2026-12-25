<script lang="ts">
  import { onMount } from 'svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import Icon from '../ui/icon/icon.svelte';
  import { Button } from '../ui/button';
  import { Input } from '../ui/input';
  import { explain } from './api';
  import { generalSurveys, putGeneral, statusOf, type GeneralSummary } from './general';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  let list = $state.raw<GeneralSummary[]>();
  let error = $state(''), title = $state('');
  let busy = $state(false);
  let opener: HTMLAnchorElement;
  /** 응답을 잃고 다시 눌러도 하나만 만들어지게 같은 ID를 쓴다 */
  let id = crypto.randomUUID();

  onMount(() => void generalSurveys().then((found) => (list = found), (e) => (error = explain(e))));

  async function create() {
    if (busy || !title.trim()) return;
    busy = true;
    error = '';
    try {
      await putGeneral(id, { baseRev: 0, anonymous: false, draft: { title: title.trim(), stages: [{ id: 's1', name: '질문', when: 'always', questions: [] }] } });
      announcer.say('새 설문을 만들었습니다.');
      // 만든 설문의 화면으로 간다(Shell이 링크를 따라간다)
      opener.setAttribute('href', `#general/${id}`);
      id = crypto.randomUUID();
      opener.click();
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
</script>

<a href="#surveys" class="back"><Icon svg={arrowLeft} />설문</a>
<h1 class="m-0" tabindex="-1" {@attach startHere}>일반 설문</h1>
<p class="m-0 text-muted-foreground">평가와 별개로 평가자에게 한 번 묻는 설문입니다.</p>
<Problem text={error} />
<a bind:this={opener} href="#general" hidden>만든 설문 열기</a>

<form class="rule flex flex-col gap-3" aria-label="새 일반 설문 만들기" onsubmit={(e) => { e.preventDefault(); void create(); }}>
  <div class="field"><label for="g-new">새 설문 제목 (필수)</label><Input id="g-new" required maxlength={200} autocomplete="off" value={title} oninput={(e) => (title = e.currentTarget.value)} /></div>
  <Button type="submit" class="self-start" aria-disabled={busy}>만들기</Button>
</form>

{#if list}
  <ul class="m-0 list-none p-0" role="list">
    {#each list as s (s.id)}
      <li class="rule flex flex-wrap items-center justify-between gap-2 pb-4">
        <div class="min-w-0">
          <h2 class="m-0 text-lg">{s.title || '제목 없는 설문'}</h2>
          <p class="m-0">{statusOf(s)} · {s.anonymous ? '익명' : '기명'}{s.publishedAt ? ` · 응답 ${s.responses} · 대상 ${s.invited}명` : ''}</p>
        </div>
        <Button href="#general/{s.id}" variant="outline">{s.publishedAt ? '결과' : '편집'}<span class="visually-hidden">: {s.title}</span></Button>
      </li>
    {:else}
      <li>아직 일반 설문이 없습니다.</li>
    {/each}
  </ul>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}
