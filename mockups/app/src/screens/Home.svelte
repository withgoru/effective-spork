<script>
  import { Button } from '$lib/components/ui/button';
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
  <section class="rule flex flex-col gap-2">
    <h2 class="with-icon m-0"><Icon name="megaphone" />중요 공지 1건</h2>
    <p class="m-0">사진 첨부 기한 안내</p>
    <Button size="lg" variant="outline" class="w-full" onclick={() => dialog.showModal()}>공지 읽기</Button>
  </section>
{/if}

<section class="rule flex flex-col gap-2">
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h2 class="m-0">{app.submitted ? '제출한 평가' : app.pending ? '제출 대기 중인 평가' : '작성 중인 평가'}</h2>
    <p class="m-0 text-sm text-muted-foreground">{app.submitted ? '제출' : app.pending ? '제출 대기' : '작성 중'}</p>
  </div>
  <p class="m-0 text-lg font-bold">서울 → 부산</p>
  <p class="m-0">11월 14일(토) KTX 101 (예시)</p>
  <p class="m-0"><label for="progress">항목 {total}개 중 {done}개 완료</label></p>
  <progress id="progress" class="w-full" max={total} value={done}></progress>
  <Button size="lg" class="w-full" onclick={() => go('check')}><Icon name="edit-pencil" />{app.submitted || app.pending ? '내용 보기' : '이어서 작성'}</Button>
</section>

<Button size="lg" variant="outline" class="w-full" onclick={() => go('upload')}><Icon name="train" />새 평가 시작</Button>

<ul class="rows" role="list">
  {#each [['surveys', 'multiple-pages', '설문'], ['inquiries', 'chat-bubble', '문의하기']] as [screen, icon, label]}
    <li><Button variant="row" size="lg" class="border-b-0" onclick={() => go(screen)}><span class="with-icon"><Icon name={icon} />{label}</span><Icon name="nav-arrow-right" /></Button></li>
  {/each}
</ul>

<dialog bind:this={dialog} aria-labelledby="notice-title" class="sheet">
  <h1 id="notice-title">사진 첨부 기한 안내</h1>
  <p>승차권 사진은 평가일로부터 5일 안에 올려 주세요. (시안용 예시 문구)</p>
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={(e) => { if (e.submitter?.value === 'ok') app.noticeRead = true; }}>
    <Button type="submit" value="ok" size="lg" autofocus><Icon name="check-circle" />확인했습니다</Button>
    <Button type="submit" value="later" size="lg" variant="outline">나중에 보기</Button>
  </form>
</dialog>
