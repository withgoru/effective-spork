<script>
  import { Button } from '$lib/components/ui/button';
  import { Label } from '$lib/components/ui/label';
  import { go } from '$lib/store.svelte.js';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
</script>

<Heading>영수증 올리기</Heading>
<p id="upload-hint">코레일톡 승차권 영수증 화면을 저장한 사진을 골라 주세요. 글자는 휴대폰 안에서 읽습니다.</p>

<div class="flex flex-col gap-2">
  <Label for="receipt" class="text-base font-bold">영수증 사진</Label>
  <input id="receipt" name="receipt" type="file" accept="image/*" aria-describedby="upload-hint" class="min-h-14 w-full rounded-lg border border-border bg-card p-3" onchange={() => go('ticket')} />
</div>

<Button size="lg" onclick={() => go('ticket')}><Icon name="camera" />예시 영수증으로 보기</Button>
<Button size="lg" variant="outline" onclick={() => go('ticket')}>영수증 없이 직접 입력</Button>
