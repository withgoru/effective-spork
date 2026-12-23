<script lang="ts">
  // 영수증에서 읽은 값은 제안일 뿐이다. 사용자가 확인해야 들어간다. 이미지는 저장하지 않는다.
  import { onDestroy } from 'svelte';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import { Label } from '../ui/label';
  import Icon from '../ui/icon/icon.svelte';
  import cameraIcon from 'iconoir/icons/regular/camera.svg?raw';
  import { parseReceipt } from '../ocr/parse';
  import { accept, propose, shown, type Field, type Proposed } from '../ocr/proposal';
  import type { Ticket } from '../survey/ticket';

  let { id, ticket, onaccept }: { id: string; ticket: Ticket; onaccept: (next: Ticket, changed: Field[]) => void } = $props();

  let phase = $state<'idle' | 'download' | 'read' | 'proposal'>('idle');
  let ratio = $state(0);
  let proposed = $state.raw<Proposed[]>([]);
  let replace = $state<Partial<Record<Field, boolean>>>({});
  let notice = $state('');
  let running: AbortController | undefined;
  let picker: HTMLInputElement;
  // 누른 버튼이 사라지므로 초점을 고르기 버튼으로 옮긴다
  const focusPick = () => document.getElementById(`${id}-pick`)?.focus();
  const busy = $derived(phase === 'download' || phase === 'read');
  // 상태 알림에는 퍼센트를 넣지 않는다. 바뀔 때마다 읽어 주면 시끄럽다.
  const message = $derived(
    phase === 'download' ? '글자 읽기 도구를 내려받고 있습니다. 처음 한 번은 오래 걸릴 수 있습니다.'
    : phase === 'read' ? '영수증을 읽고 있습니다.'
    : notice
  );

  onDestroy(() => running?.abort());

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    running?.abort();
    const control = (running = new AbortController());
    phase = 'download';
    ratio = 0;
    notice = '';
    try {
      // 영수증을 고른 사람만 도구를 받는다
      const { readText } = await import('../ocr/engine');
      const text = await readText(file, (p) => { if (running === control) ({ phase, ratio } = p); }, control.signal);
      if (running !== control) return;
      proposed = propose(parseReceipt(text));
      replace = {};
      phase = proposed.length ? 'proposal' : 'idle';
      notice = proposed.length ? '영수증에서 읽었습니다. 아래 내용이 맞는지 확인해 주세요.' : '영수증에서 승차권 내용을 찾지 못했습니다. 아래 칸에 직접 적어 주세요.';
    } catch {
      if (control.signal.aborted) return;
      phase = 'idle';
      notice = navigator.onLine ? '영수증을 읽지 못했습니다. 다시 고르거나 아래 칸에 직접 적어 주세요.' : '인터넷이 없어 글자 읽기 도구를 받지 못했습니다. 아래 칸에 직접 적어 주세요.';
    }
  }

  function cancel() {
    running?.abort();
    running = undefined;
    phase = 'idle';
    notice = '아래 칸에 직접 적어 주세요.';
    focusPick();
  }

  function confirm() {
    const { next, changed } = accept(ticket, proposed, new Set(proposed.filter((p) => replace[p.key]).map((p) => p.key)));
    if (changed.length) onaccept(next, changed);
    phase = 'idle';
    notice = changed.length ? `${changed.length}칸을 채웠습니다. 틀린 곳은 아래에서 고쳐 주세요.` : '바꾼 칸이 없습니다.';
    focusPick();
  }
</script>

<div class="flex flex-col gap-2 border-b border-[var(--silver)] pb-5">
  <p class="m-0 font-bold" id="{id}-receipt-label">코레일톡 영수증으로 채우기 <span class="text-sm font-normal text-muted-foreground">(선택)</span></p>
  <p class="m-0 text-sm text-muted-foreground" id="{id}-receipt-hint">영수증 화면을 찍은 그림을 고르면 이 기기 안에서 읽습니다. 그림은 저장하지 않습니다.</p>
  <!-- 파일 입력칸의 버튼 글자는 브라우저 언어를 따르므로 숨기고 한국어 버튼으로 연다 -->
  <input id="{id}-receipt" type="file" accept="image/*" hidden bind:this={picker} onchange={pick} />
  <Button size="lg" variant="outline" id="{id}-pick" aria-describedby="{id}-receipt-label {id}-receipt-hint" onclick={() => picker.click()}><Icon svg={cameraIcon} />영수증 고르기</Button>
  <p class="m-0 font-bold empty:sr-only" role="status">{message}</p>
  {#if busy}
    <progress class="h-3 w-full" aria-label={phase === 'download' ? '내려받기' : '읽기'} max="1" value={ratio || undefined}></progress>
    <Button variant="outline" onclick={cancel}>그만두고 직접 적기</Button>
  {:else if phase === 'proposal'}
    <dl class="m-0 flex flex-col gap-2">
      {#each proposed as p (p.key)}
        <div class="flex flex-col">
          <dt class="text-sm text-muted-foreground">{p.label}</dt>
          <dd class="m-0 text-xl font-bold">{shown(p.key, p.value)}</dd>
          {#if ticket[p.key].trim() && ticket[p.key] !== p.value}
            <dd class="m-0">
              <div class="check-row">
                <Checkbox id="{id}-replace-{p.key}" checked={replace[p.key] ?? false} onCheckedChange={(on) => (replace[p.key] = on)} />
                <Label for="{id}-replace-{p.key}"><span>적어 둔 '{shown(p.key, ticket[p.key])}' 대신 넣기<span class="visually-hidden"> ({p.label})</span></span></Label>
              </div>
            </dd>
          {/if}
        </div>
      {/each}
    </dl>
    <Button size="lg" onclick={confirm}>맞아요, 넣기</Button>
    <Button size="lg" variant="outline" onclick={cancel}>아니요, 직접 적을게요</Button>
  {/if}
</div>
