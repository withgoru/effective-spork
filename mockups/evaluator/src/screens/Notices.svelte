<script>
  import { Badge } from '$lib/components/ui/badge';
  import { app } from '$lib/store.svelte.js';
  import Heading from '$lib/components/app/Heading.svelte';
</script>

<Heading>공지사항</Heading>
<ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
  <li class="rounded-xl border border-border bg-card p-4">
    <h2 class="m-0 text-lg">사진 첨부 기한 안내</h2>
    <Badge variant={app.noticeRead ? 'secondary' : 'default'} class="h-auto text-sm">{app.noticeRead ? '확인함' : '중요 · 확인 전'}</Badge>
    <p class="mb-0">승차권 사진은 평가일로부터 5일 안에 올려 주세요. (예시)</p>
  </li>
  <li class="rounded-xl border border-border bg-card p-4">
    <h2 class="m-0 text-lg">12월 활동 안내</h2>
    <p class="mb-0">이번 달 점검 일정을 확인해 주세요. (예시)</p>
  </li>
</ul>
