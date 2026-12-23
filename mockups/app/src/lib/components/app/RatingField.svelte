<script>
  import { Textarea } from '$lib/components/ui/textarea';
  import { Label } from '$lib/components/ui/label';
  import { app, saved } from '$lib/store.svelte.js';
  import { scale, NA } from '$lib/data.js';
  import Icon from './Icon.svelte';
  let { id, label, required = true } = $props();

  // slider 지침: 네이티브 range 사용. range는 항상 값이 있으므로 "선택 전" 상태를 따로 표시한다.
  const answer = $derived(app.answers[id]);
  const level = $derived(scale.indexOf(answer) + 1); // 0 = 선택 전 또는 점검불가
  const notApplicable = $derived(answer === NA);
  const text = $derived(notApplicable ? NA : (answer ?? '아직 고르지 않았습니다'));
  // 제출을 시도한 뒤에만 오류를 보여준다(forms 지침: 검증 시점)
  const error = $derived(!app.tried ? '' : !answer ? '평가를 골라 주세요.' : notApplicable && !app.reasons[id]?.trim() ? '점검하지 못한 이유를 적어 주세요.' : '');

  function pick(v) {
    if (app.answers[id] === scale[v - 1]) return;
    app.answers[id] = scale[v - 1];
    saved();
  }
</script>

<fieldset class="m-0 flex flex-col gap-2 rounded-xl border border-border bg-card p-4" aria-describedby={error ? `${id}-error` : undefined}>
  <legend id="{id}-label" class="float-left mb-2 w-full font-bold">{label} {#if required}<span class="text-sm font-normal text-muted-foreground">(필수)</span>{/if}</legend>
  {#if error}
    <p id="{id}-error" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>
  {/if}

  <p class="m-0 text-center text-xl font-bold" class:text-muted-foreground={!level}>{text}</p>
  <!-- 가운데(보통)는 값이 안 바뀌어 input 이벤트가 없으므로 손을 뗄 때도 고른다 -->
  <input {id} class="rating-slider" class:unset={!level} type="range" min="1" max={scale.length} step="1"
    value={level || 3} disabled={notApplicable}
    style="--slider-progress: {level ? ((level - 1) / (scale.length - 1)) * 100 : 0}%"
    aria-labelledby="{id}-label" aria-valuetext={text}
    oninput={(e) => pick(+e.currentTarget.value)} onpointerup={(e) => pick(+e.currentTarget.value)} />
  <div class="flex flex-wrap justify-between gap-1">
    {#each scale as name, i}
      <button type="button" class="scale-label" disabled={notApplicable} aria-pressed={level === i + 1} onclick={() => pick(i + 1)}>{name}</button>
    {/each}
  </div>

  <label class="choice mt-2"><input type="checkbox" checked={notApplicable} onchange={(e) => { app.answers[id] = e.currentTarget.checked ? NA : undefined; saved(); }} />{NA}</label>
  {#if notApplicable}
    <Label for="{id}-reason" class="text-base">점검하지 못한 이유 (필수)</Label>
    <Textarea id="{id}-reason" required bind:value={app.reasons[id]} oninput={saved} aria-invalid={error ? 'true' : undefined} />
  {/if}
</fieldset>
