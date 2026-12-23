<script lang="ts">
  import { savedText } from './text';
  import { Textarea } from '../ui/textarea';
  import { Label } from '../ui/label';
  let { id, label, required, value, onchange }: { id: string; label: string; required: boolean; value?: string; onchange: (v: string) => void } = $props();
</script>

<div class="flex flex-col gap-2">
  <Label for={id} class="block text-lg font-semibold">{label}{#if !required}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</Label>
  <Textarea {id} class="min-h-28" rows={4} {required} {@attach savedText(value)} oninput={(e) => onchange(e.currentTarget.value)} />
</div>
