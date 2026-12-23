<script>
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import Thread from '$lib/components/app/Thread.svelte';
  import { inquiries, add, waiting, drafts } from '$lib/inquiries.svelte.js';
  import { app } from '$lib/store.svelte.js';
  const ME = '평가자 1';
  const mine = $derived(inquiries.filter((q) => q.who === ME));
  let openId = $state(''), writing = $state(false);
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
    const id = add(ME, '평가자', drafts.title.trim(), drafts.body.trim());
    drafts.title = drafts.body = '';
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
    <div class="flex flex-col gap-2"><label class="font-bold" for="q-title">제목 (필수)</label><Input id="q-title" name="title" required pattern=".*\S.*" bind:value={drafts.title} /></div>
    <div class="flex flex-col gap-2"><label class="font-bold" for="q-body">내용 (필수)</label><Textarea id="q-body" name="body" rows={5} required bind:value={drafts.body} /></div>
    <Button type="submit" size="lg"><Icon name="send" />보내기</Button>
  </form>
{:else}
  <h1 tabindex="-1">문의</h1>
  <Button size="lg" onclick={() => show('', true)}><Icon name="edit-pencil" />새 문의 쓰기</Button>
  <ul class="rows" role="list">
    {#each mine as q (q.id)}
      <li><Button variant="row" size="lg" class="border-b-0 py-3" onclick={() => show(q.id)}>
        <span class="flex min-w-0 flex-col"><span class="text-lg">{q.title}</span><span class="text-sm font-normal text-muted-foreground">{waiting(q) ? '답변을 기다립니다' : '✓ 답변이 왔습니다'} · {q.messages.at(-1).at}</span></span>
        <Icon name="nav-arrow-right" />
      </Button></li>
    {:else}
      <li class="py-3">아직 문의가 없습니다.</li>
    {/each}
  </ul>
{/if}
