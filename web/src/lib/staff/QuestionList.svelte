<script lang="ts">
  // 한 탭의 문항 목록: 고르기·옮기기·복제·삭제와 되돌리기·붙여넣기. 평가 설문과 일반 설문의 편집기가 함께 쓴다.
  import { tick } from 'svelte';
  import handleIcon from 'iconoir/icons/regular/more-horiz.svg?raw';
  import plusIcon from 'iconoir/icons/regular/plus.svg?raw';
  import type { Question, QuestionType, Stage } from '../survey/schema';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import { NativeSelect } from '../ui/native-select';
  import { Textarea } from '../ui/textarea';
  import Dialog from './Dialog.svelte';
  import { changeType, duplicate, lines, MAX_QUESTIONS, nameOf, newQuestion, typeNames } from './draft';
  import QuestionCard from './QuestionCard.svelte';
  import QuestionView from './QuestionView.svelte';
  import { flip, startDrag } from './reorder';
  import { announcer } from './ui.svelte';

  type Props = {
    stage: Stage;
    openId: string;
    hidden?: boolean;
    /** 고를 수 없는 유형(일반 설문의 사진) */
    except?: QuestionType[];
  };
  let { stage, openId = $bindable(), hidden = false, except = [] }: Props = $props();
  const full = $derived(stage.questions.length >= MAX_QUESTIONS);
  const types = $derived(Object.entries(typeNames).filter(([t]) => !except.includes(t as QuestionType)) as [QuestionType, string][]);
  let removed = $state.raw<{ stageId: string; at: number; q: Question }>();
  let pasteDialog = $state<Dialog>();
  let pasted = $state(''), pasteType = $state<QuestionType>('rating');
  const origin = new Map<string, { id: string; type: QuestionType }>();
  /** 배포하거나 새로 불러온 뒤에는 되돌릴 삭제가 없다 */
  export const forget = () => (removed = undefined);

  async function focus(elementId: string) {
    await tick();
    document.getElementById(elementId)?.focus();
  }
  function select(q: Question) {
    openId = q.id;
    focus(`title-${q.id}`);
  }
  function add(target: Stage, type: QuestionType) {
    if (target.questions.length >= MAX_QUESTIONS) return;
    // 고른 문항이 있으면 바로 아래에, 아니면 끝에
    const at = target.questions.findIndex((q) => q.id === openId);
    const item = newQuestion(type);
    target.questions.splice(at === -1 ? target.questions.length : at + 1, 0, item);
    select(item);
  }
  function addPasted() {
    const target = stage!;
    const found = lines(pasted);
    if (!found.length) return;
    let made: Question[];
    if (pasteType === 'group') {
      const group = newQuestion('group', '평가 묶음');
      group.items = found.slice(0, 50).map((label) => ({ id: `i-${crypto.randomUUID()}`, label: label.slice(0, 500) }));
      made = [group];
    } else made = found.map((label) => newQuestion(pasteType, label));
    made = made.slice(0, MAX_QUESTIONS - target.questions.length);
    if (!made.length) return;
    target.questions.push(...made);
    pasted = '';
    announcer.say(pasteType === 'group' ? `항목 ${made[0].items!.length}개인 묶음을 넣었습니다.` : `질문 ${made.length}개를 넣었습니다.`);
    select(made[0]);
  }
  async function reorder(target: Stage, from: number, to: number, focusId: string) {
    const item = target.questions[from];
    await flip(document.getElementById('cards')!, () => {
      target.questions.splice(from, 1);
      target.questions.splice(to, 0, item);
    });
    announcer.say(`${nameOf(item)}, ${to + 1}번째로 옮겼습니다.`);
    document.getElementById(focusId)?.focus();
  }
  function step(target: Stage, i: number, by: number) {
    const uid = target.questions[i].id;
    // 누른 버튼이 끝에서 꺼지면 반대쪽 버튼으로
    const button = i + by === 0 ? 'down' : i + by === target.questions.length - 1 ? 'up' : by < 0 ? 'up' : 'down';
    reorder(target, i, i + by, `${button}-${uid}`);
  }
  function arrows(event: KeyboardEvent, target: Stage, i: number) {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    if (target.questions[i + by]) reorder(target, i, i + by, `handle-${target.questions[i].id}`);
  }
  function copy(target: Stage, i: number) {
    const item = duplicate($state.snapshot(target.questions[i]) as Question);
    target.questions.splice(i + 1, 0, item);
    announcer.say('질문을 복제했습니다.');
    select(item);
  }
  function remove(target: Stage, i: number) {
    const [q] = target.questions.splice(i, 1);
    removed = { stageId: target.id, at: i, q };
    openId = '';
    announcer.say('질문을 삭제했습니다. 되돌릴 수 있습니다.');
    focus('undo');
  }
  function undo(target: Stage) {
    const { at, q } = removed!;
    target.questions.splice(at, 0, q);
    removed = undefined;
    select(q);
  }
  function retype(target: Stage, i: number, type: QuestionType) {
    const next = changeType($state.snapshot(target.questions[i]) as Question, type, origin);
    target.questions[i] = next;
    openId = next.id;
    focus(`type-${next.id}`);
  }
</script>

{#if !hidden}
  <ol class="cards" id="cards" role="list">
    {#each stage.questions as q, i (q)}
      {const open = $derived(openId === q.id)}
      <li class={['card', { open }]} data-uid={q.id}>
        <button type="button" class="handle" id="handle-{q.id}" aria-label="{nameOf(q)} 순서 바꾸기. 위아래 화살표 키로 옮깁니다"
          onpointerdown={(e) => startDrag(e, (from, to) => reorder(stage, from, to, `handle-${q.id}`))} onkeydown={(e) => arrows(e, stage, i)}><Icon svg={handleIcon} /></button>
        {#if open}
          <QuestionCard {q} {types} index={i} total={stage.questions.length} {full} onmove={(by) => step(stage, i, by)} oncopy={() => copy(stage, i)} onremove={() => remove(stage, i)} ontype={(type) => retype(stage, i, type)} />
        {:else}
          <fieldset disabled class="m-0 min-w-0 border-0 p-0"><QuestionView {q} prefix="ed" /></fieldset>
          <button type="button" class="cover" onclick={() => select(q)}><span class="visually-hidden">{nameOf(q)} 편집</span></button>
        {/if}
      </li>
    {:else}
      <li class="card">아직 질문이 없습니다.</li>
    {/each}
  </ol>
  {#if removed?.stageId === stage.id}
    <p class="rule m-0 flex flex-wrap items-center justify-between gap-2">"{nameOf(removed.q)}" 질문을 삭제했습니다.
      <Button variant="outline" id="undo" onclick={() => undo(stage)}>되돌리기</Button></p>
  {/if}
  <div class="flex flex-wrap gap-2">
    <Button size="lg" variant="outline" disabled={full} onclick={() => add(stage, 'rating')}><Icon svg={plusIcon} />질문 추가</Button>
    <Button size="lg" variant="outline" disabled={full} onclick={() => add(stage, 'info')}><Icon svg={plusIcon} />텍스트 추가</Button>
    <Button size="lg" variant="outline" disabled={full} onclick={() => pasteDialog?.show()}>여러 개 붙여넣기</Button>
  </div>
  {#if full}<p class="m-0">한 탭에는 질문을 {MAX_QUESTIONS}개까지 넣을 수 있습니다.</p>{/if}
{/if}

<Dialog bind:this={pasteDialog} title="여러 개 붙여넣기">
  <form method="dialog" class="flex flex-col gap-3" onsubmit={(e) => (e.submitter as HTMLButtonElement).value === 'ok' && addPasted()}>
    <div class="field"><label for="p-type">유형</label>
      <NativeSelect id="p-type" value={pasteType} onchange={(e) => (pasteType = e.currentTarget.value as QuestionType)}>
        {#each types.filter(([t]) => t !== 'info') as [value, label] (value)}<option {value}>{label}</option>{/each}
      </NativeSelect></div>
    <div class="field"><label for="p-text">{pasteType === 'group' ? '한 줄에 항목 하나' : '한 줄에 질문 하나'}</label>
      <Textarea id="p-text" rows={6} autofocus value={pasted} oninput={(e) => (pasted = e.currentTarget.value)} /></div>
    <div class="actions">
      <Button type="submit" value="cancel" variant="outline">취소</Button>
      <Button type="submit" value="ok">넣기{lines(pasted).length ? ` (${lines(pasted).length}줄)` : ''}</Button>
    </div>
  </form>
</Dialog>
