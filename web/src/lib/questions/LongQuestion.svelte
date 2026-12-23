<script lang="ts">
  import { savedText } from './text';
  let { id, label, required, value, onchange }: { id: string; label: string; required: boolean; value?: string; onchange: (v: string) => void } = $props();
</script>

<div class="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
  <label class="font-bold" for={id}>{label} {#if required}<span class="text-sm font-normal text-muted-foreground">(필수)</span>{/if}</label>
  <textarea class="field" {id} rows="4" {required} {@attach savedText(value)} oninput={(e) => onchange(e.currentTarget.value)}></textarea>
</div>
