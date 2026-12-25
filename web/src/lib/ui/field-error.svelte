<script lang="ts">
	import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
	import Icon from './icon/icon.svelte';

	let { id, problem }: { id: string; problem: string } = $props();
</script>

<!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다. 비어 있으면 자리를 차지하지 않는다 -->
<p {id} class="with-icon text-destructive m-0 text-base font-bold empty:sr-only" aria-live="polite">{#if problem}<Icon svg={warningIcon} />{problem}{/if}</p>
