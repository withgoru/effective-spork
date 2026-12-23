<script>
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import Thread from '$lib/components/app/Thread.svelte';
  import { inquiries, add, waiting, drafts } from '$lib/inquiries.svelte.js';
  import { accounts } from './members.svelte.js';
  import { announce, ui } from './data.svelte.js';
  let openId = $state(''), to = $state('평가자 1');
  const [titleKey, bodyKey] = [`${ui.role}:ask-title`, `${ui.role}:ask-body`];
  const thread = $derived(inquiries.find((q) => q.id === openId));
  const sorted = $derived([...inquiries].sort((a, b) => waiting(b) - waiting(a)));
  async function show(id) { openId = id; window.scrollTo(0, 0); await tick(); document.querySelector(id ? '#thread-title' : 'main h1')?.focus(); }
  function create(event) {
    event.preventDefault();
    const id = add(to, ui.role, drafts.replies[titleKey].trim(), drafts.replies[bodyKey].trim());
    drafts.replies[titleKey] = drafts.replies[bodyKey] = '';
    show(id);
    announce(`${to}에게 보냈습니다. (시안)`);
  }
</script>

<Heading>문의</Heading>
{#if thread}
  <Button variant="ghost" class="self-start" onclick={() => show('')}><Icon name="arrow-left" />문의 목록</Button>
  <div class="flex max-w-2xl flex-col gap-4">
    <h2 id="thread-title" tabindex="-1" class="m-0 text-lg">{thread.who}: {thread.title}</h2>
    <Thread {thread} role={ui.role} onsent={() => announce('답장을 보냈습니다. (시안)')} />
  </div>
{:else}
  <ul class="rows" role="list">
    {#each sorted as q (q.id)}
      <li class="flex flex-wrap items-center justify-between gap-2 py-3">
        <div>
          <h2 class="m-0 text-lg">{q.title}</h2>
          <p class="m-0">{q.who} · {q.messages.at(-1).at} · <strong>{waiting(q) ? '⚠ 답변 필요' : '답변 완료'}</strong></p>
        </div>
        <Button variant="outline" onclick={() => show(q.id)}>열기<span class="visually-hidden"> {q.title}</span></Button>
      </li>
    {/each}
  </ul>
  <form class="flex flex-col gap-3" aria-label="평가자에게 새로 묻기" onsubmit={create}>
    <h2 class="m-0 text-lg">평가자에게 새로 묻기</h2>
    <div class="field"><label for="i-to">받는 사람</label><NativeSelect id="i-to" bind:value={to}>{#each accounts.filter((a) => a.role === '평가자' && a.active) as a (a.email)}<option>{a.name}</option>{/each}</NativeSelect></div>
    <div class="field"><label for="i-title">제목 (필수)</label><Input id="i-title" name="title" required pattern=".*\S.*" bind:value={drafts.replies[titleKey]} /></div>
    <div class="field"><label for="i-body">내용 (필수)</label><Textarea id="i-body" name="body" rows={3} required bind:value={drafts.replies[bodyKey]} /></div>
    <Button type="submit" class="self-start"><Icon name="send" />보내기</Button>
  </form>
{/if}
