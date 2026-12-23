<script>
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import Icon from './Icon.svelte';
  import { drafts } from '$lib/inquiries.svelte.js';
  let { thread, role, onsent } = $props();
  const key = $derived(`${role}:${thread.id}`); // 쓰던 글은 계정별로
  function send(event) {
    event.preventDefault();
    const text = drafts.replies[key]?.trim();
    if (!text) return document.getElementById('reply').focus();
    thread.messages.push({ role, at: '방금', text });
    drafts.replies[key] = '';
    onsent();
  }
</script>

<ol class="rows" role="list">
  {#each thread.messages as m}
    <li class={['py-3', m.role === role ? 'ps-8' : 'pe-8']}>
      <p class="m-0 font-bold">{m.role === role ? '나' : m.role === '평가자' ? thread.who : m.role} <span class="text-sm font-normal text-muted-foreground">{m.at}</span></p>
      <p class="m-0 whitespace-pre-line">{m.text}</p>
    </li>
  {/each}
</ol>
<form class="flex flex-col gap-2" onsubmit={send}>
  <label class="font-bold" for="reply">답장</label>
  <Textarea id="reply" name="reply" rows={3} required bind:value={drafts.replies[key]} />
  <Button type="submit" size="lg"><Icon name="send" />보내기</Button>
</form>
