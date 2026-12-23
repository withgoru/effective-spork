<script>
  // tabs 지침: focusgroup="tablist"(미지원 브라우저는 폴리필), 방향키로 이동하면 바로 선택, 한 줄 가로 스크롤
  import { tick } from 'svelte';
  let { tabs, active, onselect, prefix = '', label } = $props();
  async function reveal(uid) {
    await tick();
    document.getElementById(`${prefix}tab-${uid}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
  }
  $effect(() => { reveal(active); });
</script>

<div class="tablist" role="tablist" focusgroup="tablist nomemory" aria-label={label}>
  {#each tabs as t, i (t.uid)}
    <button type="button" role="tab" id="{prefix}tab-{t.uid}" aria-selected={t.uid === active} focusgroupstart={t.uid === active ? '' : undefined}
      onfocus={() => onselect(t.uid)} onclick={() => onselect(t.uid)}>{t.name.trim() || `탭 ${i + 1}`}</button>
  {/each}
</div>
