<script>
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Heading from '$lib/components/app/Heading.svelte';
  import { surveys, editor, sec } from './surveys.svelte.js';
  import { results, view } from './results.svelte.js';
  function open(id) { view.id = id; location.hash = 'results'; }
  let title = $state('');
  function edit(id) { editor.id = id; location.hash = 'editor'; }
  function create(event) {
    event.preventDefault();
    const id = `s${Date.now()}`;
    surveys.push({ id, title: title.trim(), description: '', kind: '일반 설문', term: '제8기', version: 1, deployed: false, anonymous: false, sections: [sec('섹션 1')] });
    edit(id);
  }
</script>

<Heading>설문</Heading>
<ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
  {#each surveys as s (s.id)}
    <li class="panel flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 class="m-0 text-lg">{s.title}</h2>
        <p class="m-0">{s.term} · {s.kind} · 버전 {s.version} · <strong>{s.deployed ? '배포됨' : '작성 중'}</strong>{s.anonymous ? ' · 익명' : ''}</p>
      </div>
      <Button variant="outline" onclick={() => edit(s.id)}>{s.deployed ? '보기' : '편집'}<span class="visually-hidden"> {s.title}</span></Button>
    </li>
  {/each}
</ul>
<form class="panel flex flex-wrap items-end gap-3" aria-label="새 일반 설문" onsubmit={create}>
  <div class="field grow"><label for="new-title">새 일반 설문 제목</label><Input id="new-title" name="title" required pattern=".*\S.*" bind:value={title} autocomplete="off" /></div>
  <Button type="submit">빈 양식으로 만들기</Button>
</form>

<section aria-labelledby="res" class="flex flex-col gap-3">
  <h2 id="res" class="m-0 text-lg">일반 설문 결과</h2>
  <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
    {#each results as r (r.id)}
      <li class="panel flex flex-wrap items-center justify-between gap-2">
        <div><h3 class="m-0 text-base">{r.title}</h3><p class="m-0">{r.anonymous ? '익명' : '실명'} · {r.closed ? '마감' : '진행 중'} ({r.deadline}) · 응답 {r.answered}/{r.invited}명</p></div>
        <Button variant="outline" onclick={() => open(r.id)}>결과 보기<span class="visually-hidden"> {r.title}</span></Button>
      </li>
    {/each}
  </ul>
</section>
