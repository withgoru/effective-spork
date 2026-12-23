<script>
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  import { evaluatorsOf, terms, ui, statuses, routes, announce } from './data.svelte.js';
  let done = $state(false);
  let term = $state(ui.term);
  function submit(event) {
    event.preventDefault();
    done = true;
    announce('시안이라 파일은 만들어지지 않습니다.');
  }
</script>

<Heading>내보내기</Heading>
<form class="panel flex flex-col gap-4" aria-label="내보내기 조건" onsubmit={submit}>
  <div class="fields">
    <div class="field"><label for="x-term">기수</label><select class="control" id="x-term" name="term" bind:value={term}>{#each terms as t}<option>{t}</option>{/each}</select></div>
    <div class="field"><label for="x-who">평가자</label><select class="control" id="x-who" name="who"><option value="">전체</option>{#each evaluatorsOf(term) as w}<option>{w}</option>{/each}</select></div>
    <div class="field"><label for="x-from">탑승일 시작 (비우면 전체)</label><Input id="x-from" name="from" type="date"  /></div>
    <div class="field"><label for="x-to">탑승일 끝</label><Input id="x-to" name="to" type="date"  /></div>
    <div class="field"><label for="x-route">노선</label><select class="control" id="x-route" name="route"><option value="">전체</option>{#each routes as r}<option>{r}</option>{/each}</select></div>
  </div>
  <fieldset class="m-0 flex flex-wrap gap-2 border-0 p-0">
    <legend class="mb-2 font-bold">상태</legend>
    {#each statuses as s}<label class="choice"><input type="checkbox" name="status" value={s} checked={s === '확정'} />{s}</label>{/each}
  </fieldset>
  <label class="choice"><input type="checkbox" name="crew" aria-describedby="crew-hint" />승무원 성명·인상착의 포함</label>
  <p id="crew-hint" class="m-0 text-muted-foreground">기본은 제외합니다. 필요한 경우에만 선택하세요.</p>
  <Button type="submit" size="lg"><Icon name="download" />엑셀 파일 받기</Button>
  {#if done}<p class="m-0">시안이라 파일은 만들어지지 않습니다.</p>{/if}
</form>
