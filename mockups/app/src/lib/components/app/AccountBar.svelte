<script>
  // 누구로 로그인했는지와 로그아웃을 모든 화면 위쪽에 둔다
  import { Button } from '$lib/components/ui/button';
  let { name, role, onlogout, width, class: className = '' } = $props();
</script>

<div class={['border-b border-[var(--silver)]', className]}>
  <div class={['mx-auto flex flex-wrap items-center justify-between gap-x-2 px-4', width]}>
    <p class="m-0"><span class="visually-hidden">로그인한 계정: </span><strong>{name}</strong> · {role}</p>
    <Button variant="ghost" class="-me-4" onclick={onlogout}>로그아웃</Button>
  </div>
</div>
