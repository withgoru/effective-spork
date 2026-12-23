<script>
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Heading from '$lib/components/app/Heading.svelte';
  import { surveys, editor, sec } from './surveys.svelte.js';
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
