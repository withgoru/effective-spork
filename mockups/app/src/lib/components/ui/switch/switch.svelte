<script lang="ts">
	import { Switch as SwitchPrimitive } from "bits-ui";
	import { cn, type WithoutChildrenOrChild } from "$lib/utils.ts";

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<SwitchPrimitive.RootProps> = $props();
</script>

<!-- 켜짐은 색과 손잡이 위치로 함께 보인다 -->
<SwitchPrimitive.Root
	bind:ref
	bind:checked
	data-slot="switch"
	class={cn(
		"border-input data-[state=checked]:border-primary data-[state=checked]:bg-primary bg-background inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 p-0.5 outline-none disabled:cursor-not-allowed disabled:opacity-50",
		className
	)}
	{...restProps}
>
	<SwitchPrimitive.Thumb class="bg-input data-[state=checked]:bg-primary-foreground block size-5 rounded-full data-[state=checked]:translate-x-5 forced-colors:bg-[CanvasText]" />
</SwitchPrimitive.Root>
