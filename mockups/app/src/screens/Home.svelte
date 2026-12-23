<script>
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import { Badge } from '$lib/components/ui/badge';
  import { app, go } from '$lib/store.svelte.js';
  import { stages } from '$lib/data.js';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  let dialog;
  const total = stages.reduce((n, s) => n + s.items.length + (s.fields?.length ?? 0), 0);
  const done = $derived(Object.values(app.answers).filter(Boolean).length + Object.values(app.fields).filter((v) => v?.trim()).length);
</script>

<Heading>홍길동 님의 평가</Heading>

{#if !app.noticeRead}
  <Card.Root class="border-2 border-primary text-base">
    <Card.Header><h2 class="m-0 flex gap-2"><Icon name="megaphone" />중요 공지 1건</h2></Card.Header>
    <Card.Content><p class="m-0">사진 첨부 기한 안내</p></Card.Content>
    <Card.Content><Button size="lg" variant="outline" class="w-full" onclick={() => dialog.showModal()}>공지 읽기</Button></Card.Content>
  </Card.Root>
{/if}

<Card.Root class="text-base">
  <Card.Header>
    <h2 class="m-0">{app.submitted ? '제출한 평가' : '작성 중인 평가'}</h2>
    <Badge variant="secondary" class="h-auto text-sm">{app.submitted ? '제출' : '작성 중'}</Badge>
  </Card.Header>
  <Card.Content>
    <p class="m-0 text-lg font-bold">강릉 → 청량리</p>
    <p class="m-0">12월 20일(일) KTX-이음 800 (예시)</p>
    <p class="m-0 mt-2"><label for="progress">항목 {total}개 중 {done}개 완료</label></p>
    <progress id="progress" class="w-full" max={total} value={done}></progress>
  </Card.Content>
  <Card.Content><Button size="lg" class="w-full" onclick={() => go('check')}><Icon name="edit-pencil" />{app.submitted ? '내용 보기' : '이어서 작성'}</Button></Card.Content>
</Card.Root>

<Button size="lg" variant="outline" class="w-full" onclick={() => go('upload')}><Icon name="train" />새 평가 시작</Button>

<Button size="lg" variant="outline" class="w-full" onclick={() => go('surveys')}><Icon name="multiple-pages" />설문</Button>
<Button size="lg" variant="outline" class="w-full" onclick={() => go('inquiries')}><Icon name="chat-bubble" />문의하기</Button>

<dialog bind:this={dialog} aria-labelledby="notice-title" class="m-auto w-[min(32rem,calc(100%-2rem))] rounded-xl border border-border bg-card p-5 text-foreground">
  <h1 id="notice-title" class="mt-0">사진 첨부 기한 안내</h1>
  <p>승차권 사진은 평가일로부터 5일 안에 올려 주세요. (시안용 예시 문구)</p>
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => { if (e.submitter?.value === 'ok') app.noticeRead = true; }}>
    <Button type="submit" value="ok" size="lg" autofocus><Icon name="check-circle" />확인했습니다</Button>
    <Button type="submit" value="later" size="lg" variant="outline">나중에 보기</Button>
  </form>
</dialog>
