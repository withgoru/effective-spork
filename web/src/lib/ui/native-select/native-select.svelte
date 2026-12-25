<script lang="ts">
	// shadcn-svelte native-select. 휴대폰의 기본 고르기 창을 그대로 쓴다.
	import { constrained, controlClass, validity } from "../control.ts";
	import FieldError from "../field-error.svelte";
	import { cn, type WithElementRef } from "#lib/utils.ts";
	import type { HTMLSelectAttributes } from "svelte/elements";
	import chevron from "iconoir/icons/regular/nav-arrow-down.svg?raw";
	import Icon from "../icon/icon.svelte";

	let {
		ref = $bindable(null),
		value,
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLSelectAttributes> = $props();
	const uid = $props.id();
	let problem = $state("");
	const watch = validity((p) => (problem = p));
	const checked = $derived(constrained(restProps));
	// 쓰는 곳이 스스로 알리는 오류(aria-invalid)가 있으면 그것만 보인다
	const own = $derived(!!restProps["aria-invalid"] && restProps["aria-invalid"] !== "false");
	const described = $derived([restProps["aria-describedby"], !own && problem && `${uid}-error`].filter(Boolean).join(" ") || undefined);
</script>

<div class="relative w-full" data-slot="native-select-wrapper">
	<select
		bind:this={ref}
		data-slot="native-select"
		class={cn(
			controlClass,
			"appearance-none py-2 pe-11",
			className
		)}
		{value}
		{...restProps}
		aria-invalid={own || !!problem ? true : checked ? false : undefined}
		aria-describedby={described}
		{@attach watch}
	>
		{@render children?.()}
	</select>
	<span class="pointer-events-none absolute end-3 top-1/2 flex -translate-y-1/2"><Icon svg={chevron} /></span>
</div>
{#if checked}<FieldError id="{uid}-error" problem={own ? "" : problem} />{/if}
