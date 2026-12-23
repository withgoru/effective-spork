<script>
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import Thread from '$lib/components/app/Thread.svelte';
  import { inquiries, add, waiting } from '$lib/inquiries.svelte.js';
  import { app } from '$lib/store.svelte.js';
  const ME = '평가자 1';
  const mine = $derived(inquiries.filter((q) => q.who === ME));
  let openId = $state(''), writing = $state(false), title = $state(''), body = $state('');
  const thread = $derived(inquiries.find((q) => q.id === openId));

  function say(message) { app.status = ''; setTimeout(() => (app.status = message), 100); }
  async function show(id, isNew = false) {
    openId = id; writing = isNew;
    window.scrollTo(0, 0);
    await tick();
    document.querySelector('main h1')?.focus();
  }
  function create(event) {
    event.preventDefault();
    const id = add(ME, '평가자', title.trim(), body.trim());
    title = body = '';
    show(id);
    say('문의를 보냈습니다');
  }
</script>

{#if thread}
  <Button variant="ghost" class="self-start" onclick={() => show('')}><Icon name="arrow-left" />문의 목록</Button>
  {#key openId}<Heading>{thread.title}</Heading>{/key}
  <Thread {thread} role="평가자" onsent={() => say('답장을 보냈습니다')} />
{:else if writing}
  <Button variant="ghost" class="self-start" onclick={() => show('')}><Icon name="arrow-left" />문의 목록</Button>
  <h1 tabindex="-1">새 문의</h1>
  <form class="flex flex-col gap-4" onsubmit={create}>
    <div class="flex flex-col gap-2"><label class="font-bold" for="q-title">제목 (필수)</label><Input id="q-title" name="title" required pattern=".*\S.*" bind:value={title} /></div>
    <div class="flex flex-col gap-2"><label class="font-bold" for="q-body">내용 (필수)</label><Textarea id="q-body" name="body" rows={5} required bind:value={body} /></div>
    <Button type="submit" size="lg"><Icon name="send" />보내기</Button>
  </form>
{:else}
  <h1 tabindex="-1">문의</h1>
  <Button size="lg" onclick={() => show('', true)}><Icon name="edit-pencil" />새 문의 쓰기</Button>
  <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
    {#each mine as q (q.id)}
      <li><Button variant="outline" class="h-auto w-full flex-col items-start gap-1 p-4 text-start whitespace-normal" onclick={() => show(q.id)}>
        <span class="text-lg">{q.title}</span><span class="font-normal">{waiting(q) ? '답변을 기다립니다' : '✓ 답변이 왔습니다'} · {q.messages.at(-1).at}</span>
      </Button></li>
    {:else}
      <li>아직 문의가 없습니다.</li>
    {/each}
  </ul>
{/if}
