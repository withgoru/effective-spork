<script>
  import { NativeSelect } from '$lib/components/ui/native-select';
  import { Button } from '$lib/components/ui/button';
  import Heading from '$lib/components/app/Heading.svelte';
  import { stages } from '$lib/data.js';
  import BarChart from './BarChart.svelte';
  import RatingChart from './RatingChart.svelte';
  import { evaluations, evaluatorsOf, items, routes, statuses, terms, ui, open, announce } from './data.svelte.js';

  const all = $derived(evaluations.filter((e) => e.term === ui.term));
  // 불인정은 평가 점수 통계에서 뺀다
  const valid = $derived(all.filter((e) => e.status !== '불인정'));
  const count = (s) => all.filter((e) => e.status === s).length;
  const scores = (list) => list.flatMap((e) => Object.values(e.ratings)).filter((v) => v > 0);
  const average = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

  const monthly = $derived([...new Set(all.map((e) => e.date.slice(0, 7)))].sort()
    .map((m) => ({ label: `${Number(m.slice(5))}월`, value: all.filter((e) => e.date.startsWith(m)).length })));
  const distribution = $derived(stages.map((s) => {
    const counts = [0, 0, 0, 0, 0, 0];
    for (const e of valid) s.items.forEach((_, i) => counts[e.ratings[`${s.id}-${i}`]]++);
    return { label: s.name, counts };
  }));
  const byRoute = $derived(routes.map((r) => {
    const list = valid.filter((e) => e.route === r);
    const avg = average(scores(list));
    return { label: `${r} (${list.length}건)`, value: avg, text: avg.toFixed(2) };
  }));
  const lowItems = $derived(items.map((item) => {
    const v = valid.map((e) => e.ratings[item.key]).filter((x) => x > 0);
    const rate = v.length ? (v.filter((x) => x <= 2).length / v.length) * 100 : 0;
    return { label: `${item.stage}: ${item.label}`, value: rate, text: rate.toFixed(1) };
  }).sort((a, b) => b.value - a.value).slice(0, 5));
  const byPerson = $derived(evaluatorsOf(ui.term)
    .map((who) => ({ label: who, value: all.filter((e) => e.who === who).length }))
    .sort((a, b) => b.value - a.value));

  function show(event) {
    event.preventDefault();
    ui.term = new FormData(event.target).get('term');
    announce(`${ui.term} 데이터를 표시합니다.`);
  }
</script>

<Heading>{ui.term} 대시보드</Heading>
<form class="flex flex-wrap items-end gap-3" onsubmit={show} aria-label="기수 선택">
  <div class="field"><label for="d-term">기수</label>
    <NativeSelect id="d-term" name="term">{#each terms as t}<option selected={t === ui.term}>{t}</option>{/each}</NativeSelect></div>
  <Button type="submit">보기</Button>
</form>

<dl class="fields m-0">
  <div class="rule"><dt class="text-muted-foreground">전체 평가</dt><dd class="m-0 text-2xl font-bold">{all.length}건</dd></div>
  {#each statuses as s}
    <div class="rule"><dt class="text-muted-foreground">{s === '제출' ? '검토 대기' : s}</dt><dd class="m-0 text-2xl font-bold">{count(s)}건</dd></div>
  {/each}
  <div class="rule"><dt class="text-muted-foreground">참여한 평가자</dt><dd class="m-0 text-2xl font-bold">{byPerson.length}명</dd></div>
  <div class="rule"><dt class="text-muted-foreground">평균 점수 (5점)</dt><dd class="m-0 text-2xl font-bold">{average(scores(valid)).toFixed(2)}</dd></div>
</dl>

<div class="charts">
  <RatingChart rows={distribution} />
  <BarChart id="c-route" title="노선별 평균 점수" note="매우미흡 1점 ~ 매우우수 5점, 점검불가·불인정 제외" rows={byRoute} max={5} unit="점" valueLabel="평균" />
  <BarChart id="c-low" title="미흡 이하가 많은 문항" note="상위 5개, 문항별 미흡·매우미흡 비율" rows={lowItems} unit="%" valueLabel="비율" />
  <BarChart id="c-month" title="월별 평가 건수" note="탑승일 기준" rows={monthly} unit="건" valueLabel="건수" />
  <BarChart id="c-person" title="평가자별 평가 건수" rows={byPerson} unit="건" valueLabel="건수" />
</div>

<section class="rule" aria-labelledby="todo">
  <h2 id="todo" class="mt-0">검토 대기 {count('제출')}건</h2>
  <ul class="rows" role="list">
    {#each all.filter((e) => e.status === '제출').slice(0, 5) as e (e.id)}
      <li class="flex flex-wrap items-center justify-between gap-2 py-2">
        <span>{e.date} {e.who} · {e.train} · {e.leg}{#each e.flags as f} · <strong>⚠ {f}</strong>{/each}</span>
        <Button variant="outline" onclick={() => open(e.id)}>검토<span class="visually-hidden"> {e.date} {e.who}</span></Button>
      </li>
    {:else}
      <li class="py-3">검토할 평가가 없습니다.</li>
    {/each}
  </ul>
  <p class="mb-0"><a href="#list">평가 목록 전체 보기</a></p>
</section>
