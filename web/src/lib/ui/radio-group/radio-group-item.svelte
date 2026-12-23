<script lang="ts">
	import { RadioGroup as RadioGroupPrimitive } from "bits-ui";
	import { cn, type WithoutChildrenOrChild } from "#lib/utils.ts";

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<RadioGroupPrimitive.ItemProps> = $props();
</script>

<!-- 고른 표시는 굵은 테두리로 그린다(forced-colors에서도 남는다) -->
<RadioGroupPrimitive.Item
	bind:ref
	data-slot="radio-group-item"
	class={cn(
		"border-input bg-background data-[state=checked]:border-primary size-6 shrink-0 cursor-pointer rounded-full border-2 p-0 outline-none data-[state=checked]:border-[7px]",
		className
	)}
	{...restProps}
/>
