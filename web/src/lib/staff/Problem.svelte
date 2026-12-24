<script lang="ts">
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import Icon from '../ui/icon/icon.svelte';
  let { text }: { text: string } = $props();
</script>

<!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
<p class="with-icon m-0 font-bold text-destructive empty:sr-only" role="alert">{#if text}<Icon svg={warningIcon} />{text}{/if}</p>
