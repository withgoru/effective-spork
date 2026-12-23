<script lang="ts">
	// Iconoir SVG를 장식으로 넣는다. 뜻은 항상 옆의 글자가 전한다.
	let { svg }: { svg: string } = $props();
</script>

<span class="icon" aria-hidden="true">{@html svg}</span>
