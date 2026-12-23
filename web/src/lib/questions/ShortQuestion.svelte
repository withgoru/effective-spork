<script lang="ts">
  import { savedText } from './text';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  let { id, label, hint, required, value, onchange }: { id: string; label: string; hint?: string; required: boolean; value?: string; onchange: (v: string) => void } = $props();
</script>

<div class="flex flex-col gap-2">
  <Label for={id} class="block text-lg font-semibold">{label}{#if !required}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</Label>
  {#if hint}<p class="m-0 text-sm text-muted-foreground" id="{id}-hint">{hint}</p>{/if}
  <Input {id} type="text" {required} autocomplete="off" enterkeyhint="done" aria-describedby={hint ? `${id}-hint` : undefined} {@attach savedText(value)} oninput={(e) => onchange(e.currentTarget.value)} />
</div>
