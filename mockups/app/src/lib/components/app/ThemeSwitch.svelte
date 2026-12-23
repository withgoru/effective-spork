<script>
  import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
  import { Label } from '$lib/components/ui/label';
  import { theme, setTheme } from '$lib/theme.svelte.js';
  const uid = $props.id();
</script>

<fieldset class="m-0 flex min-w-0 flex-col border-0 p-0">
  <legend class="p-0 font-bold" id="{uid}-legend">화면 모드</legend>
  <RadioGroup class="flex flex-wrap gap-x-6" aria-labelledby="{uid}-legend" value={theme.value} onValueChange={setTheme}>
    {#each [['system', '시스템'], ['light', '밝게'], ['dark', '어둡게']] as [v, label]}
      <div class="check-row">
        <RadioGroupItem id="{uid}-{v}" value={v} />
        <Label for="{uid}-{v}">{label}</Label>
      </div>
    {/each}
  </RadioGroup>
</fieldset>
