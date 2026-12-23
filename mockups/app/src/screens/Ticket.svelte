<script>
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Label } from '$lib/components/ui/label';
  import { go, saved } from '$lib/store.svelte.js';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  let editing = $state(false);
  let t = $state({ date: '2026-12-20', from: '강릉', dep: '18:23', to: '청량리', arr: '20:15', type: 'KTX-이음', no: '800' });
  const fields = [['date', '이용일자', 'date'], ['from', '출발역', 'text'], ['dep', '출발 시각', 'time'], ['to', '도착역', 'text'], ['arr', '도착 시각', 'time'], ['type', '열차 종류', 'text'], ['no', '열차번호', 'text']];
</script>

<Heading>승차권이 맞나요?</Heading>

<div class="ticket p-4">
  <p class="m-0 text-muted-foreground">{t.date} · {t.type} {t.no}</p>
  <div class="my-3 flex flex-wrap items-center justify-between gap-2">
    <p class="m-0"><span class="block text-2xl font-bold">{t.from}</span><span class="text-xl">{t.dep} 출발</span></p>
    <Icon name="arrow-right" />
    <p class="m-0"><span class="block text-2xl font-bold">{t.to}</span><span class="text-xl">{t.arr} 도착</span></p>
  </div>
  <p class="ticket-cut m-0 pt-3 text-sm text-muted-foreground">일반실 1매 · 승차권 번호 00000-0000-00000-00 (예시)</p>
</div>

{#if editing}
  <form class="flex flex-col gap-5" aria-label="승차권 정보 수정" onsubmit={(e) => { e.preventDefault(); editing = false; saved(); }}>
    {#each fields as [key, label, type]}
      <div class="flex flex-col gap-1">
        <Label for="t-{key}" class="text-base font-bold">{label} (필수)</Label>
        <Input id="t-{key}" name={key} {type} required bind:value={t[key]} autocomplete="off" inputmode={key === 'no' ? 'numeric' : undefined} />
      </div>
    {/each}
    <Button type="submit" size="lg">수정 완료</Button>
  </form>
{:else}
  <Button size="lg" onclick={() => go('check')}><Icon name="check-circle" />맞아요</Button>
  <Button size="lg" variant="outline" onclick={() => (editing = true)}><Icon name="edit-pencil" />직접 수정</Button>
{/if}
