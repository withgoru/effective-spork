<script lang="ts">
  // 값을 받고 변경만 알린다. 저장 방식은 모른다.
  import { scale, type Rating } from '../survey/schema';
  import { savedText } from './text';
  import infoIcon from 'iconoir/icons/regular/info-circle.svg?raw';
  import { Checkbox } from '../ui/checkbox';
  import { Label } from '../ui/label';
  import { Textarea } from '../ui/textarea';
  import Icon from '../ui/icon/icon.svelte';
  let { id, label, hint, required, value, onchange }: { id: string; label: string; hint?: string; required: boolean; value?: Rating; onchange: (v: Rating) => void } = $props();
  const v = $derived(value ?? { score: null, notApplicable: false, reason: '' });

  // slider 지침: 네이티브 range를 쓴다. 다만 손가락은 화면을 넘기다 슬라이더를 스칠 수 있어,
  // 터치 중에는 화면에만 보여 주고 손을 뗄 때 저장한다. 스크롤로 바뀌면(pointercancel) 되돌린다.
  // 키보드·마우스·화면 낭독기는 input 즉시 저장한다.
  let touching = false;
  let draft = $state<number | null>(null);
  const level = $derived(v.notApplicable ? 0 : (draft ?? v.score ?? 0)); // 0 = 선택 전 또는 점검불가
  const text = $derived(v.notApplicable ? '점검불가' : level ? scale[level - 1] : '아직 고르지 않았습니다');

  function pick(score: number) {
    if (v.score !== score) onchange({ ...v, score });
  }
  // 선택 전 손잡이는 가운데에 있어, 방향키를 그대로 두면 '보통'을 건너뛴다. 첫 방향키는 보통을 고른다.
  function arrow(e: KeyboardEvent) {
    if (level || e.altKey || e.ctrlKey || e.metaKey || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    pick(3);
  }
  function release(e: PointerEvent & { currentTarget: HTMLInputElement }) {
    if (e.button !== 0) return;
    touching = false;
    draft = null;
    // 가운데(보통)는 값이 안 바뀌어 input 이벤트가 없으므로 손을 뗄 때도 고른다
    pick(+e.currentTarget.value);
  }
  function cancel(e: PointerEvent & { currentTarget: HTMLInputElement }) {
    touching = false;
    draft = null;
    e.currentTarget.value = String(v.score ?? 3);
  }
</script>

<!-- 선을 하나만 긋고, 고른 값은 라벨 한 곳에서만 보여 준다. 화면 낭독기는 aria-valuetext로 읽는다. -->
<fieldset class="rating">
  <legend id="{id}-label">{label}{#if required}<span class="visually-hidden"> (필수)</span>{:else}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</legend>
  {#if hint}<p class="m-0 text-sm text-muted-foreground">{hint}</p>{/if}
  <!-- 고른 뒤에도 자리를 남긴다. 아래가 올라오면 두 번째 누름이 '점검불가'에 닿는다 -->
  <p class={['rating-hint', { invisible: level || v.notApplicable }]}><Icon svg={infoIcon} />{required ? '필수 · ' : ''}아직 고르지 않았습니다</p>
  <input {id} class={['rating-slider', { unset: !level }]} type="range" min="1" max={scale.length} step="1"
    value={level || 3} disabled={v.notApplicable}
    style="--slider-progress: {level ? ((level - 1) / (scale.length - 1)) * 100 : 0}%"
    aria-labelledby="{id}-label" aria-valuetext={text}
    onkeydown={arrow}
    onpointerdown={(e) => (touching = e.pointerType === 'touch')}
    oninput={(e) => (touching ? (draft = +e.currentTarget.value) : pick(+e.currentTarget.value))}
    onpointerup={release} onpointercancel={cancel} />
  <!-- 좁은 화면에서도 한 줄. 네 글자 단계명은 두 끝이 똑같이 '매우' 뒤에서 줄바꿈된다.
       키보드는 슬라이더로 같은 값을 고르므로 Tab 순서에서 뺀다. 화면 낭독기의 탐색에는 남는다. -->
  <div class="grid grid-cols-5">
    {#each scale as name, i (name)}
      <button type="button" class="scale-label" tabindex="-1" disabled={v.notApplicable} aria-pressed={level === i + 1} onclick={() => pick(i + 1)}><span>{#if name.startsWith('매우')}매우<wbr />{name.slice(2)}{:else}{name}{/if}</span></button>
    {/each}
  </div>
  <div class="check-row">
    <Checkbox id="{id}-skip" checked={v.notApplicable} onCheckedChange={(checked) => onchange({ ...v, notApplicable: checked })} />
    <Label for="{id}-skip">점검불가</Label>
  </div>
  {#if v.notApplicable}
    <Label for="{id}-reason" class="mb-1 text-base font-bold">점검하지 못한 이유 (필수)</Label>
    <Textarea id="{id}-reason" class="min-h-20" rows={2} required {@attach savedText(v.reason)} oninput={(e) => onchange({ ...v, reason: e.currentTarget.value })} />
  {/if}
</fieldset>
