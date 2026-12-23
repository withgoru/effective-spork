<script lang="ts">
	// shadcn-svelte native-select. 휴대폰의 기본 고르기 창을 그대로 쓴다.
	import { cn, type WithElementRef } from "$lib/utils.ts";
	import type { HTMLSelectAttributes } from "svelte/elements";
	import chevron from "iconoir/icons/regular/nav-arrow-down.svg?raw";
	import Icon from "../icon/icon.svelte";

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLSelectAttributes> = $props();
</script>

<div class="relative w-full" data-slot="native-select-wrapper">
	<select
		bind:this={ref}
		data-slot="native-select"
		class={cn(
			"border-input bg-background min-h-12 w-full min-w-0 rounded-lg border px-3 text-base outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:border-2 appearance-none py-2 pe-11",
			className
		)}
		bind:value
		{...restProps}
	>
		{@render children?.()}
	</select>
	<span class="pointer-events-none absolute end-3 top-1/2 flex -translate-y-1/2"><Icon svg={chevron} /></span>
</div>
