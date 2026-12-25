<script lang="ts">
	import { constrained, controlClass, validity } from "../control.ts";
	import FieldError from "../field-error.svelte";
	import { cn, type WithElementRef, type WithoutChildren } from "#lib/utils.ts";
	import type { HTMLTextareaAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		"data-slot": dataSlot = "textarea",
		...restProps
	}: WithoutChildren<WithElementRef<HTMLTextareaAttributes>> = $props();
	const uid = $props.id();
	let problem = $state("");
	const watch = validity((p) => (problem = p));
	const checked = $derived(constrained(restProps));
	// 쓰는 곳이 스스로 알리는 오류(aria-invalid)가 있으면 그것만 보인다
	const own = $derived(!!restProps["aria-invalid"] && restProps["aria-invalid"] !== "false");
	const described = $derived([restProps["aria-describedby"], !own && problem && `${uid}-error`].filter(Boolean).join(" ") || undefined);
</script>

<textarea
	bind:this={ref}
	data-slot={dataSlot}
	class={cn(
		controlClass,
		"field-sizing-content max-h-[40dvh] py-3",
		className
	)}
	{...restProps}
	aria-invalid={own || !!problem ? true : checked ? false : undefined}
	aria-describedby={described}
	{@attach watch}
></textarea>
{#if checked}<FieldError id="{uid}-error" problem={own ? "" : problem} />{/if}
