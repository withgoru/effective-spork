<script>
  // 모든 화면 머리글의 밝게/어둡게 전환. '시스템'까지 고르는 곳은 ThemeSwitch.
  import { Button } from '$lib/components/ui/button';
  import { toggleTheme } from '$lib/theme.svelte.js';
  import Icon from './Icon.svelte';
</script>

<Button variant="ghost" class="size-12 shrink-0 p-0" onclick={toggleTheme}>
  <span class="when-light"><Icon name="half-moon" /><span class="visually-hidden">어두운 화면으로 바꾸기</span></span>
  <span class="when-dark"><Icon name="sun-light" /><span class="visually-hidden">밝은 화면으로 바꾸기</span></span>
</Button>
