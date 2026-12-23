<script>
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { Button } from '$lib/components/ui/button';
  import Heading from '$lib/components/app/Heading.svelte';
  import { evaluations, evaluatorsOf, terms, ui, statuses, routes, open, announce } from './data.svelte.js';
  let filter = $state({ term: ui.term, who: '', status: '', route: '' });
  let term = $state(ui.term); // 평가자 목록은 고른 기수를 따른다
  let sort = $state({ key: 'date', dir: 'descending' });
  const columns = [['date', '탑승일'], ['who', '평가자'], ['train', '열차'], ['leg', '구간'], ['status', '상태'], ['arrived', '도착 시각']];
  const collator = new Intl.Collator('ko', { numeric: true });
  const pick = (f) => evaluations.filter((e) => e.term === f.term && (!f.who || e.who === f.who) && (!f.status || e.status === f.status) && (!f.route || e.route === f.route));
  const rows = $derived(pick(filter).sort((a, b) => (sort.dir === 'ascending' ? 1 : -1) * collator.compare(a[sort.key], b[sort.key])));

  // forms 지침: 선택을 바꾸는 것만으로 조회하지 않고, 버튼으로 조회
  function search(event) {
    event.preventDefault();
    const data = new FormData(event.target);
    filter = Object.fromEntries(data);
    ui.term = filter.term;
    announce(`${pick(filter).length}건을 찾았습니다.`);
  }
  function sortBy(key, label) {
    sort = { key, dir: sort.key === key && sort.dir === 'ascending' ? 'descending' : 'ascending' };
    announce(`${label} ${sort.dir === 'ascending' ? '오름차순' : '내림차순'}으로 정렬했습니다.`);
  }
</script>

<Heading>평가 목록</Heading>
<search class="rule">
  <form class="fields items-end" onsubmit={search}>
    <div class="field"><label for="f-term">기수</label>
      <NativeSelect id="f-term" name="term" bind:value={term}>{#each terms as t}<option>{t}</option>{/each}</NativeSelect></div>
    <div class="field"><label for="f-who">평가자</label>
      <NativeSelect id="f-who" name="who"><option value="">전체</option>{#each evaluatorsOf(term) as w}<option>{w}</option>{/each}</NativeSelect></div>
    <div class="field"><label for="f-status">상태</label>
      <NativeSelect id="f-status" name="status"><option value="">전체</option>{#each statuses as s}<option>{s}</option>{/each}</NativeSelect></div>
    <div class="field"><label for="f-route">노선</label>
      <NativeSelect id="f-route" name="route"><option value="">전체</option>{#each routes as r}<option>{r}</option>{/each}</NativeSelect></div>
    <Button type="submit">조회</Button>
  </form>
</search>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="table-wrapper" tabindex="0" role="region" aria-labelledby="list-caption">
  <table>
    <caption id="list-caption">제출된 평가 {rows.length}건</caption>
    <thead>
      <tr>
        {#each columns as [key, label]}
          <th scope="col" aria-sort={sort.key === key ? sort.dir : undefined}><button type="button" aria-description="정렬 가능" onclick={() => sortBy(key, label)}>{label}</button></th>
        {/each}
        <th scope="col">확인할 점</th>
        <th scope="col">검토</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as e (e.id)}
        <tr>
          <th scope="row">{e.date}</th>
          <td>{e.who}</td><td>{e.train}</td><td>{e.leg}</td><td>{e.status}</td><td>{e.arrived}</td>
          <td>{e.flags.length ? '⚠ ' + e.flags.join(', ') : '없음'}</td>
          <td><Button variant="outline" onclick={() => open(e.id)}>열기<span class="visually-hidden"> {e.date} {e.who}</span></Button></td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
