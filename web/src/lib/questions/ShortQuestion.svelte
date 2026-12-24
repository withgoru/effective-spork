<script lang="ts">
  import { parseNumber } from '../survey/values';
  import { savedText } from './text';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  type Props = { id: string; label: string; hint?: string; required: boolean; type?: 'text' | 'number' | 'date' | 'time'; value?: string | number | null; onchange: (v: string | number | null) => void };
  let { id, label, hint, required, type = 'text', value, onchange }: Props = $props();
  // 수는 JSON 수로 저장한다. 비었으면 null. 수로 읽을 수 없으면 적은 글자를 그대로 두고 검수와 제출에서 잘못 적은 것으로 잡는다.
  // type="number"는 읽을 수 없는 글자를 빈 값으로 주어 저장된 답이 지워지므로 쓰지 않는다.
  const read = (text: string) => (type !== 'number' ? text : !text.trim() ? null : (parseNumber(text) ?? text));
  const wrong = $derived(type === 'number' && typeof value === 'string' && !!value.trim());
  const described = $derived([hint && `${id}-hint`, type === 'number' && `${id}-note`].filter(Boolean).join(' ') || undefined);
</script>

<div class="flex flex-col gap-2">
  <Label for={id} class="block text-lg font-semibold">{label}{#if !required}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</Label>
  {#if hint}<p class="m-0 text-sm text-muted-foreground" id="{id}-hint">{hint}</p>{/if}
  <Input {id} type={type === 'number' ? 'text' : type} inputmode={type === 'number' ? 'decimal' : undefined} {required} autocomplete="off" enterkeyhint="done" aria-invalid={wrong || undefined} aria-describedby={described} {@attach savedText(String(value ?? ''))} oninput={(e) => onchange(read(e.currentTarget.value))} />
  {#if type === 'number'}<p class="m-0 text-sm text-destructive empty:sr-only" id="{id}-note">{wrong ? '숫자만 적어 주세요.' : ''}</p>{/if}
</div>
