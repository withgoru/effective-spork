<script>
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Label } from '$lib/components/ui/label';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import { announce, ui } from './data.svelte.js';
  import { drafts } from '$lib/inquiries.svelte.js';
  const [titleKey, bodyKey] = [`${ui.role}:notice-title`, `${ui.role}:notice-body`];
  let list = $state([{ title: '사진 첨부 기한 안내', important: true, read: 14 }]);
  let important = $state(false), dialog;
  function ask(event) { event.preventDefault(); dialog.showModal(); }
  function send(event) {
    if (event.submitter?.value !== 'ok') return;
    list.unshift({ title: drafts.replies[titleKey], important, read: 0 });
    drafts.replies[titleKey] = drafts.replies[bodyKey] = '';
    important = false;
    announce('공지를 보냈습니다. (시안)');
  }
</script>

<Heading>공지</Heading>
<form class="rule flex flex-col gap-4" aria-label="새 공지" onsubmit={ask}>
  <div class="field"><label for="n-title">제목 (필수)</label><Input id="n-title" name="title" required bind:value={drafts.replies[titleKey]} /></div>
  <div class="field"><label for="n-body">내용 (필수)</label><p id="n-hint" class="m-0 text-muted-foreground">푸시 알림에는 개인정보를 넣지 않습니다.</p><Textarea id="n-body" name="body" rows={4} required aria-describedby="n-hint" bind:value={drafts.replies[bodyKey]} /></div>
  <div class="check-row"><Checkbox id="n-important" name="important" bind:checked={important} /><Label for="n-important">중요 공지 (평가자가 "확인했습니다"를 눌러야 닫힘)</Label></div>
  <p class="m-0">푸시를 켜지 않은 평가자 3명은 앱을 열어야 볼 수 있습니다. (예시)</p>
  <Button type="submit" size="lg"><Icon name="send" />보내기</Button>
</form>

<section class="rule" aria-labelledby="sent">
  <h2 id="sent" class="mt-0">보낸 공지</h2>
  <ul class="rows" role="list">
    {#each list as n}<li class="py-3">{n.important ? '[중요] ' : ''}{n.title} — 확인 {n.read}/20명</li>{/each}
  </ul>
</section>

<dialog bind:this={dialog} aria-labelledby="send-title" class="sheet wide">
  <h1 id="send-title">평가자 20명에게 보낼까요?</h1>
  <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2" onsubmit={send}>
    <Button type="submit" value="cancel" variant="outline" autofocus>취소</Button>
    <Button type="submit" value="ok">보내기</Button>
  </form>
</dialog>
