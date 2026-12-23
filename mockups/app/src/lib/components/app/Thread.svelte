<script>
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import Icon from './Icon.svelte';
  let { thread, role, onsent } = $props();
  let text = $state('');
  function send(event) {
    event.preventDefault();
    if (!text.trim()) return document.getElementById('reply').focus();
    thread.messages.push({ role, at: '방금', text: text.trim() });
    text = '';
    onsent();
  }
</script>

<ol class="m-0 flex list-none flex-col gap-3 p-0" role="list">
  {#each thread.messages as m}
    <li class={['rounded-xl border border-border p-3', m.role === role ? 'ms-6 bg-secondary' : 'me-6 bg-card']}>
      <p class="m-0 font-bold">{m.role === role ? '나' : m.role === '평가자' ? thread.who : m.role} <span class="text-sm font-normal">{m.at}</span></p>
      <p class="m-0 whitespace-pre-line">{m.text}</p>
    </li>
  {/each}
</ol>
<form class="flex flex-col gap-2" onsubmit={send}>
  <label class="font-bold" for="reply">답장</label>
  <Textarea id="reply" name="reply" rows={3} required bind:value={text} />
  <Button type="submit" size="lg"><Icon name="send" />보내기</Button>
</form>
