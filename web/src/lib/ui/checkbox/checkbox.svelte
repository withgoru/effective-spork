<script lang="ts">
	import { Checkbox as CheckboxPrimitive } from "bits-ui";
	import checkIcon from "iconoir/icons/regular/check.svg?raw";
	import minusIcon from "iconoir/icons/regular/minus.svg?raw";
	import Icon from "../icon/icon.svelte";
	import { cn, type WithoutChildrenOrChild } from "#lib/utils.ts";

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		indeterminate = $bindable(false),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<CheckboxPrimitive.RootProps> = $props();
</script>

<CheckboxPrimitive.Root
	bind:ref
	data-slot="checkbox"
	class={cn(
		"border-input bg-background data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:border-primary peer flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-2 p-0 outline-none disabled:cursor-not-allowed disabled:opacity-50",
		className
	)}
	bind:checked
	bind:indeterminate
	{...restProps}
>
	{#snippet children({ checked, indeterminate })}
		<div data-slot="checkbox-indicator" class="text-current transition-none">
			{#if checked}
				<Icon svg={checkIcon} />
			{:else if indeterminate}
				<Icon svg={minusIcon} />
			{/if}
		</div>
	{/snippet}
</CheckboxPrimitive.Root>
