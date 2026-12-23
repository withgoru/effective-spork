<script lang="ts">
  import { savedText } from './text';
  let { id, label, hint, required, value, onchange }: { id: string; label: string; hint?: string; required: boolean; value?: string; onchange: (v: string) => void } = $props();
</script>

<div class="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
  <label class="font-bold" for={id}>{label} {#if required}<span class="text-sm font-normal text-muted-foreground">(필수)</span>{/if}</label>
  {#if hint}<p class="m-0 text-sm text-muted-foreground" id="{id}-hint">{hint}</p>{/if}
  <input class="field" {id} type="text" {required} autocomplete="off" enterkeyhint="done" aria-describedby={hint ? `${id}-hint` : undefined} {@attach savedText(value)} oninput={(e) => onchange(e.currentTarget.value)} />
</div>
