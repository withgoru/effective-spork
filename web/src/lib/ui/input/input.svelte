<script lang="ts">
	// shadcn-svelte input. 값을 묶지 않는다: savedText가 defaultValue로 채워야 한글 조합이 안전하다.
	import type { HTMLInputAttributes } from "svelte/elements";
	import { constrained, controlClass, validity } from "../control.ts";
	import FieldError from "../field-error.svelte";
	import { cn, type WithElementRef } from "#lib/utils.ts";

	let {
		ref = $bindable(null),
		class: className,
		"data-slot": dataSlot = "input",
		...restProps
	}: WithElementRef<HTMLInputAttributes> = $props();
	const uid = $props.id();
	let problem = $state("");
	const watch = validity((p) => (problem = p));
	const checked = $derived(constrained(restProps));
	// 쓰는 곳이 스스로 알리는 오류(aria-invalid)가 있으면 그것만 보인다
	const own = $derived(!!restProps["aria-invalid"] && restProps["aria-invalid"] !== "false");
	const described = $derived([restProps["aria-describedby"], !own && problem && `${uid}-error`].filter(Boolean).join(" ") || undefined);
</script>

<input
	bind:this={ref}
	data-slot={dataSlot}
	class={cn(
		controlClass,
		"py-2",
		className
	)}
	{...restProps}
	aria-invalid={own || !!problem ? true : checked ? false : undefined}
	aria-describedby={described}
	{@attach watch}
/>
{#if checked}<FieldError id="{uid}-error" problem={own ? "" : problem} />{/if}
