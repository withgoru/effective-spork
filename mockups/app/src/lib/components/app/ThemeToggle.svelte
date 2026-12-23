<script>
  // 모든 화면 머리글의 밝게/어둡게 전환. '시스템'까지 고르는 곳은 ThemeSwitch.
  import { Button } from '$lib/components/ui/button';
  import { toggleTheme } from '$lib/theme.svelte.js';
  import Icon from './Icon.svelte';
</script>

<!-- 보이는 글자가 할 일이다(web/과 같게). 두 상태를 모두 두고 CSS로 고른다 -->
<Button variant="outline" class="min-w-12 shrink-0 flex-col gap-0 px-2 py-1 text-sm leading-tight" onclick={toggleTheme}>
  <span class="when-light"><Icon name="half-moon" />어둡게</span>
  <span class="when-dark"><Icon name="sun-light" />밝게</span>
  <span class="visually-hidden">바꾸기</span>
</Button>
