<script>
  // web/src/lib/questions/RatingQuestion.svelte와 같은 모양·조작. 값은 시안의 메모리에만 둔다.
  import { Textarea } from '$lib/components/ui/textarea';
  import { Label } from '$lib/components/ui/label';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { app, saved } from '$lib/store.svelte.js';
  import { scale, NA } from '$lib/data.js';
  import Icon from './Icon.svelte';
  let { id, label, required = true } = $props();

  const answer = $derived(app.answers[id]);
  const notApplicable = $derived(answer === NA);
  // 터치 중에는 화면에만 보여 주고 손을 뗄 때 저장한다(스크롤하다 스친 것은 pointercancel)
  let touching = false;
  let draft = $state(null);
  const level = $derived(notApplicable ? 0 : (draft ?? scale.indexOf(answer) + 1)); // 0 = 선택 전 또는 점검불가
  const text = $derived(notApplicable ? NA : level ? scale[level - 1] : '아직 고르지 않았습니다');
  // 제출을 시도한 뒤에만 오류를 보여준다(forms 지침: 검증 시점)
  const error = $derived(!app.tried ? '' : !answer ? '평가를 골라 주세요.' : notApplicable && !app.reasons[id]?.trim() ? '점검하지 못한 이유를 적어 주세요.' : '');

  function pick(v) {
    if (app.answers[id] === scale[v - 1]) return;
    app.answers[id] = scale[v - 1];
    saved();
  }
  // 선택 전 첫 방향키는 '보통'을 고른다
  function arrow(e) {
    if (level || e.altKey || e.ctrlKey || e.metaKey || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    pick(3);
  }
  function release(e) {
    if (e.button !== 0) return;
    touching = false;
    draft = null;
    pick(+e.currentTarget.value);
  }
  function cancel(e) {
    touching = false;
    draft = null;
    e.currentTarget.value = String(scale.indexOf(answer) + 1 || 3);
  }
</script>

<fieldset class="rating rule" aria-describedby={error ? `${id}-error` : undefined}>
  <legend id="{id}-label">{label}{#if required}<span class="visually-hidden"> (필수)</span>{/if}</legend>
  {#if error}
    <p id="{id}-error" class="with-icon m-0 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>
  {/if}
  <p class={['rating-hint', { invisible: level || notApplicable }]}><Icon name="info-circle" />{required ? '필수 · ' : ''}아직 고르지 않았습니다</p>
  <input {id} class={['rating-slider', { unset: !level }]} type="range" min="1" max={scale.length} step="1"
    value={level || 3} disabled={notApplicable}
    style="--slider-progress: {level ? ((level - 1) / (scale.length - 1)) * 100 : 0}%"
    aria-labelledby="{id}-label" aria-valuetext={text}
    onkeydown={arrow}
    onpointerdown={(e) => (touching = e.pointerType === 'touch')}
    oninput={(e) => (touching ? (draft = +e.currentTarget.value) : pick(+e.currentTarget.value))}
    onpointerup={release} onpointercancel={cancel} />
  <div class="grid grid-cols-5">
    {#each scale as name, i (name)}
      <button type="button" class="scale-label" disabled={notApplicable} aria-pressed={level === i + 1} onclick={() => pick(i + 1)}><span>{#if name.startsWith('매우')}매우<wbr />{name.slice(2)}{:else}{name}{/if}</span></button>
    {/each}
  </div>
  <div class="check-row">
    <Checkbox id="{id}-skip" checked={notApplicable} onCheckedChange={(checked) => { app.answers[id] = checked ? NA : undefined; saved(); }} />
    <Label for="{id}-skip">{NA}</Label>
  </div>
  {#if notApplicable}
    <Label for="{id}-reason" class="mb-1 text-base font-bold">점검하지 못한 이유 (필수)</Label>
    <Textarea id="{id}-reason" class="min-h-20" rows={2} required bind:value={app.reasons[id]} oninput={saved} aria-invalid={error ? 'true' : undefined} />
  {/if}
</fieldset>
