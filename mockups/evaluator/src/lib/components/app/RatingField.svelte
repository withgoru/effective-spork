<script>
  import { Textarea } from '$lib/components/ui/textarea';
  import { Label } from '$lib/components/ui/label';
  import { app, saved } from '$lib/store.svelte.js';
  import { ratings } from '$lib/data.js';
  import Icon from './Icon.svelte';
  let { id, label } = $props();
  // 제출을 시도한 뒤에만 오류를 보여준다(forms 지침: 검증 시점)
  const error = $derived(!app.tried ? '' : !app.answers[id] ? '평가를 골라 주세요.' : app.answers[id] === '점검불가' && !app.reasons[id]?.trim() ? '점검하지 못한 이유를 적어 주세요.' : '');
</script>

<fieldset class="m-0 flex flex-col gap-2 rounded-xl border border-border bg-card p-4" aria-describedby={error ? `${id}-error` : undefined}>
  <!-- 필수 표시는 글자와 required 속성 둘 다 -->
  <legend class="float-left mb-2 w-full font-bold">{label} <span class="text-sm font-normal text-muted-foreground">(필수)</span></legend>
  {#if error}
    <p id="{id}-error" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>
  {/if}
  <div class="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5em),1fr))]">
    {#each ratings as r, i}
      <label class="choice"><input id="{id}-{i}" type="radio" name={id} value={r} required bind:group={app.answers[id]} onchange={saved} />{r}</label>
    {/each}
  </div>
  {#if app.answers[id] === '점검불가'}
    <Label for="{id}-reason" class="text-base">점검하지 못한 이유 (필수)</Label>
    <Textarea id="{id}-reason" required bind:value={app.reasons[id]} oninput={saved} aria-invalid={error && !app.reasons[id]?.trim() ? 'true' : undefined} />
  {/if}
</fieldset>
