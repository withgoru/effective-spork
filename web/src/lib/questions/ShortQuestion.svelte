<script lang="ts">
  import { savedText } from './text';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  type Props = { id: string; label: string; hint?: string; required: boolean; type?: 'text' | 'number' | 'date' | 'time'; value?: string | number | null; onchange: (v: string | number | null) => void };
  let { id, label, hint, required, type = 'text', value, onchange }: Props = $props();
  // 수는 JSON 수로 저장한다. 비었으면 null
  const read = (input: HTMLInputElement) => (type !== 'number' ? input.value : Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : null);
</script>

<div class="flex flex-col gap-2">
  <Label for={id} class="block text-lg font-semibold">{label}{#if !required}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</Label>
  {#if hint}<p class="m-0 text-sm text-muted-foreground" id="{id}-hint">{hint}</p>{/if}
  <Input {id} {type} {required} autocomplete="off" enterkeyhint="done" step={type === 'number' ? 'any' : undefined} aria-describedby={hint ? `${id}-hint` : undefined} {@attach savedText(String(value ?? ''))} oninput={(e) => onchange(read(e.currentTarget))} />
</div>
