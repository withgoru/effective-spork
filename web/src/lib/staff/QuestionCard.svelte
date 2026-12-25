<script lang="ts">
  // 고른 문항만 그 자리에서 편집한다(mockups/app/src/admin/QuestionCard.svelte)
  import { tick } from 'svelte';
  import arrowDown from 'iconoir/icons/regular/arrow-down.svg?raw';
  import arrowUp from 'iconoir/icons/regular/arrow-up.svg?raw';
  import copyIcon from 'iconoir/icons/regular/copy.svg?raw';
  import plusIcon from 'iconoir/icons/regular/plus.svg?raw';
  import trashIcon from 'iconoir/icons/regular/trash.svg?raw';
  import xIcon from 'iconoir/icons/regular/xmark.svg?raw';
  import type { Question, QuestionType } from '../survey/schema';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import Icon from '../ui/icon/icon.svelte';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  import { NativeSelect } from '../ui/native-select';
  import { Textarea } from '../ui/textarea';
  import { entry, hasOptions, lines, MAX_ENTRIES, nameOf } from './draft';

  type Props = {
    q: Question; index: number; total: number; full: boolean;
    /** 고를 수 있는 유형 */
    types: [QuestionType, string][];
    onmove: (by: number) => void; oncopy: () => void; onremove: () => void; ontype: (type: QuestionType) => void;
  };
  let { q, types, index, total, full, onmove, oncopy, onremove, ontype }: Props = $props();
  const id = $derived(q.id);
  const name = $derived(nameOf(q));
  const kind = $derived(q.type === 'group' ? '항목' : '옵션');
  const entries = $derived(q.type === 'group' ? q.items : q.options);
  const prefix = $derived(q.type === 'group' ? 'i' : 'o');
  const crew = $derived(q.id.startsWith('crew-'));

  async function focus(at: number) {
    await tick();
    document.getElementById(`e-${id}-${at}`)?.focus();
  }
  async function add(at: number) {
    if (entries!.length >= MAX_ENTRIES) return;
    entries!.splice(at, 0, entry(prefix, ''));
    await focus(at);
  }
  async function remove(i: number) {
    entries!.splice(i, 1);
    await focus(Math.max(0, i - 1));
  }
  /** 여러 줄을 붙여 넣으면 줄마다 하나 */
  async function paste(event: ClipboardEvent, i: number) {
    const found = lines(event.clipboardData?.getData('text') ?? '');
    if (found.length < 2) return;
    event.preventDefault();
    const [first, ...rest] = found;
    const current = entries![i];
    current.label = (current.label.trim() ? current.label : first).slice(0, 500);
    const more = current.label === first.slice(0, 500) ? rest : found;
    entries!.splice(i + 1, 0, ...more.slice(0, MAX_ENTRIES - entries!.length).map((label) => entry(prefix, label)));
    await focus(Math.min(entries!.length - 1, i + more.length));
  }
  const number = (value: string) => Number(value);
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-end gap-3">
    <div class="field grow basis-60">
      <label for="title-{id}">{q.type === 'info' ? '제목 (선택)' : '질문'}</label>
      <Input class="text-lg font-bold" id="title-{id}" maxlength={500} autocomplete="off" value={q.label} oninput={(e) => (q.label = e.currentTarget.value)} />
    </div>
    <div class="field basis-60">
      <label for="type-{id}">유형</label>
      <NativeSelect id="type-{id}" value={q.type} onchange={(e) => ontype(e.currentTarget.value as QuestionType)}>
        {#each types as [value, label] (value)}<option {value}>{label}</option>{/each}
      </NativeSelect>
    </div>
  </div>

  {#if q.type === 'info'}
    <div class="field"><label for="text-{id}">내용</label><Textarea id="text-{id}" rows={4} maxlength={5000} value={q.text ?? ''} oninput={(e) => (q.text = e.currentTarget.value)} /></div>
  {:else}
    <div class="field"><label for="hint-{id}">설명 (선택)</label><Input id="hint-{id}" maxlength={500} autocomplete="off" value={q.hint ?? ''} oninput={(e) => (q.hint = e.currentTarget.value)} /></div>
  {/if}

  {#if entries}
    <ol class="m-0 flex list-none flex-col gap-2 p-0" role="list">
      {#each entries as item, i (item)}
        <li class="flex items-center gap-2">
          <span aria-hidden="true">{i + 1}.</span>
          <Input id="e-{id}-{i}" aria-label="{kind} {i + 1}" maxlength={500} autocomplete="off" value={item.label} oninput={(e) => (item.label = e.currentTarget.value)} onpaste={(e: ClipboardEvent) => paste(e, i)}
            onkeydown={(e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) (e.preventDefault(), add(i + 1)); }} />
          {#if entries.length > 1}<Button variant="ghost" class="px-2" aria-label="{kind} {i + 1} 삭제" onclick={() => remove(i)}><Icon svg={xIcon} /></Button>{/if}
        </li>
      {/each}
    </ol>
    <p class="m-0 text-sm text-muted-foreground">여러 줄을 붙여 넣으면 줄마다 {kind} 하나가 됩니다.</p>
    <div class="flex flex-wrap items-center gap-x-4">
      <Button variant="ghost" aria-disabled={entries.length >= MAX_ENTRIES} onclick={() => add(entries.length)}><Icon svg={plusIcon} />{kind} 추가</Button>
      {#if hasOptions(q.type)}
        <div class="check-row"><Checkbox id="other-{id}" checked={!!q.other} onCheckedChange={(on) => (q.other = on)} /><Label for="other-{id}">"기타" 직접 입력 넣기</Label></div>
      {/if}
    </div>
  {:else if q.type === 'scale'}
    <div class="fields">
      <div class="field"><label for="min-{id}">시작</label><NativeSelect id="min-{id}" value={q.min} onchange={(e) => (q.min = number(e.currentTarget.value))}><option value={0}>0</option><option value={1}>1</option></NativeSelect></div>
      <div class="field"><label for="max-{id}">끝</label><NativeSelect id="max-{id}" value={q.max} onchange={(e) => (q.max = number(e.currentTarget.value))}>{#each [2, 3, 4, 5, 6, 7, 8, 9, 10] as n (n)}<option value={n}>{n}</option>{/each}</NativeSelect></div>
      <div class="field"><label for="minl-{id}">시작 설명</label><Input id="minl-{id}" maxlength={500} value={q.minLabel ?? ''} oninput={(e) => (q.minLabel = e.currentTarget.value)} /></div>
      <div class="field"><label for="maxl-{id}">끝 설명</label><Input id="maxl-{id}" maxlength={500} value={q.maxLabel ?? ''} oninput={(e) => (q.maxLabel = e.currentTarget.value)} /></div>
    </div>
  {/if}

  <div class="flex flex-wrap items-center justify-end gap-x-2 border-t border-[var(--silver)] pt-2">
    {#if q.type !== 'info'}
      <div class="check-row"><Checkbox id="required-{id}" checked={q.required} onCheckedChange={(on) => (q.required = on)} /><Label for="required-{id}">필수</Label></div>
      <div class="check-row me-auto"><Checkbox id="sensitive-{id}" disabled={crew} checked={crew || !!q.sensitive} onCheckedChange={(on) => (q.sensitive = on)} /><Label for="sensitive-{id}">민감 정보 (내보내기에서 기본 제외)</Label></div>
    {/if}
    <Button variant="ghost" class="flex-col gap-0.5 px-3 py-1 text-sm" id="up-{id}" aria-label="{name} 위로 옮기기" disabled={index === 0} onclick={() => onmove(-1)}><Icon svg={arrowUp} />위로</Button>
    <Button variant="ghost" class="flex-col gap-0.5 px-3 py-1 text-sm" id="down-{id}" aria-label="{name} 아래로 옮기기" disabled={index === total - 1} onclick={() => onmove(1)}><Icon svg={arrowDown} />아래로</Button>
    <Button variant="ghost" class="flex-col gap-0.5 px-3 py-1 text-sm" aria-label="{name} 복제" disabled={full} onclick={oncopy}><Icon svg={copyIcon} />복제</Button>
    <Button variant="ghost" class="flex-col gap-0.5 px-3 py-1 text-sm" aria-label="{name} 삭제" onclick={onremove}><Icon svg={trashIcon} />삭제</Button>
  </div>
</div>
