<script lang="ts">
  // 값을 받고 변경만 알린다. 저장 방식은 모른다.
  import { tick } from 'svelte';
  import ReceiptScan from './ReceiptScan.svelte';
  import type { Field } from '../ocr/proposal';
  import { emptyTicket, routes, trainTypes, type Ticket } from '../survey/ticket';
  import { savedText } from './text';
  let { id, value, onchange }: { id: string; value?: Ticket; onchange: (v: Ticket) => void } = $props();
  // 항목이 늘기 전에 저장한 값에도 빈칸이 채워지게 합친다
  const v = $derived({ ...emptyTicket, ...value });
  // 열차번호 칸을 벗어날 때만 알린다. 치는 중인 칸은 고쳐 쓰지 않는다.
  let numberError = $state(false);

  const set = <K extends keyof Ticket>(key: K, next: Ticket[K]) => onchange({ ...v, [key]: next });

  let root: HTMLDivElement;
  async function fill(next: Ticket, changed: Field[]) {
    onchange(next);
    if (changed.includes('trainNumber')) numberError = false;
    await tick();
    // 한 번이라도 손댄 칸은 defaultValue로 바뀌지 않으므로 값을 직접 넣는다
    for (const key of changed) root.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${key}"]`)!.value = next[key];
  }

  const texts = [
    { key: 'inspector', label: '점검자', autocomplete: 'name' },
    { key: 'from', label: '출발역', autocomplete: 'off' },
    { key: 'to', label: '도착역', autocomplete: 'off' }
  ] as const;
  const selects = [
    { key: 'route', label: '점검 노선', options: routes },
    { key: 'trainType', label: '열차 종류', options: trainTypes }
  ] as const;
  const questions = [
    { key: 'boardedAtOrigin', legend: '이 열차가 처음 출발하는 역(시발역)에서 타셨나요?', yes: '예, 시발역에서 탔어요', no: '아니요, 중간 역에서 탔어요' },
    { key: 'alightedAtTerminus', legend: '이 열차의 마지막 역(종착역)에서 내리셨나요?', yes: '예, 종착역에서 내렸어요', no: '아니요, 중간 역에서 내렸어요' }
  ] as const;
</script>

{#snippet required()}<span class="text-sm font-normal text-muted-foreground">(필수)</span>{/snippet}

{#snippet station(name: string, text: string)}
  <p class="m-0 min-w-0"><span class="block text-sm text-muted-foreground">{name}</span><span class={['text-2xl font-bold', { 'text-muted-foreground': !text }]}>{text || '—'}</span></p>
{/snippet}

<div bind:this={root} {id} class="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4">
  <div class="ticket p-4" role="group" aria-label="승차권 미리보기">
    <p class="m-0 text-muted-foreground">{v.inspectedAt ? v.inspectedAt.replace('T', ' ') : '점검일시'} · {v.trainType || '열차 종류'} {v.trainNumber}</p>
    <div class="my-3 flex flex-wrap items-center justify-between gap-2">
      {@render station('출발', v.from)}
      <span class="text-2xl" aria-hidden="true">→</span>
      {@render station('도착', v.to)}
    </div>
    <p class="ticket-cut m-0 pt-3 text-sm text-muted-foreground">{v.route || '점검 노선'} · 점검자 {v.inspector || '—'}</p>
  </div>

  <ReceiptScan {id} ticket={v} onaccept={fill} />

  <div class="flex flex-col gap-1">
    <label class="font-bold" for="{id}-inspectedAt">점검일시 {@render required()}</label>
    <input class="field" id="{id}-inspectedAt" name="inspectedAt" type="datetime-local" required {@attach savedText(v.inspectedAt)} oninput={(e) => set('inspectedAt', e.currentTarget.value)} />
  </div>

  {#each texts as f (f.key)}
    <div class="flex flex-col gap-1">
      <label class="font-bold" for="{id}-{f.key}">{f.label} {@render required()}</label>
      <input class="field" id="{id}-{f.key}" name={f.key} type="text" required autocomplete={f.autocomplete} autocorrect="off" spellcheck="false" enterkeyhint="done"
        {@attach savedText(v[f.key])} oninput={(e) => set(f.key, e.currentTarget.value)} />
    </div>
  {/each}

  {#each selects as f (f.key)}
    <div class="flex flex-col gap-1">
      <label class="font-bold" for="{id}-{f.key}">{f.label} {@render required()}</label>
      <select class="field" id="{id}-{f.key}" name={f.key} required value={v[f.key]} onchange={(e) => set(f.key, e.currentTarget.value)}>
        <option value="">골라 주세요</option>
        {#each f.options as option (option)}<option value={option}>{option}</option>{/each}
      </select>
    </div>
  {/each}

  <div class="flex flex-col gap-1">
    <label class="font-bold" for="{id}-trainNumber">열차번호 {@render required()}</label>
    <p class="m-0 text-sm text-muted-foreground" id="{id}-trainNumber-hint">숫자만 적어 주세요. 예: 800</p>
    <input class="field" id="{id}-trainNumber" name="trainNumber" type="text" inputmode="numeric" required autocomplete="off" enterkeyhint="done"
      aria-describedby="{id}-trainNumber-hint{numberError ? ` ${id}-trainNumber-error` : ''}" aria-invalid={numberError}
      {@attach savedText(v.trainNumber)}
      oninput={(e) => {
        const typed = e.currentTarget.value;
        if (!/\D/.test(typed)) numberError = false;
        set('trainNumber', typed.replace(/\D/g, ''));
      }}
      onblur={(e) => (numberError = /\D/.test(e.currentTarget.value))} />
    {#if numberError}<p class="m-0 font-bold text-destructive" id="{id}-trainNumber-error" role="alert">⚠ 숫자가 아닌 글자는 저장되지 않습니다. 숫자만 남겨 주세요.</p>{/if}
  </div>

  {#each questions as q (q.key)}
    <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend class="mb-2 p-0 font-bold">{q.legend} {@render required()}</legend>
      {#each [true, false] as answer (answer)}
        <label class="choice"><input type="radio" name="{id}-{q.key}" required checked={v[q.key] === answer} onchange={() => set(q.key, answer)} />{answer ? q.yes : q.no}</label>
      {/each}
    </fieldset>
  {/each}
</div>
