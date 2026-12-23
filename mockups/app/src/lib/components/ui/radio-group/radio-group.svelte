<script lang="ts">
	import { RadioGroup as RadioGroupPrimitive } from "bits-ui";
	import { cn } from "$lib/utils.ts";

	let {
		ref = $bindable(null),
		class: className,
		value = $bindable(""),
		...restProps
	}: RadioGroupPrimitive.RootProps = $props();

	// bits-ui는 고른 것이 없으면 화살표 키로 초점만 옮긴다. 기본 라디오처럼 옮긴 곳을 고른다.
	function choose(e: KeyboardEvent) {
		const target = e.target as HTMLElement;
		if (e.key.startsWith("Arrow") && target.getAttribute("role") === "radio") target.click();
	}
</script>

<RadioGroupPrimitive.Root
	bind:ref
	bind:value
	data-slot="radio-group"
	class={cn("grid", className)}
	onkeyup={choose}
	{...restProps}
/>
