<script lang="ts">
	// shadcn-svelte input. 값을 묶지 않는다: savedText가 defaultValue로 채워야 한글 조합이 안전하다.
	import type { HTMLInputAttributes } from "svelte/elements";
	import { cn, type WithElementRef } from "#lib/utils.ts";

	let {
		ref = $bindable(null),
		class: className,
		"data-slot": dataSlot = "input",
		...restProps
	}: WithElementRef<HTMLInputAttributes> = $props();
</script>

<input
	bind:this={ref}
	data-slot={dataSlot}
	class={cn(
		"border-input bg-background min-h-12 w-full min-w-0 rounded-lg border px-3 text-base outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:border-2 py-2",
		className
	)}
	{...restProps}
/>
