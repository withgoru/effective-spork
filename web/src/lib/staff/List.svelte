<script lang="ts" module>
  import { emptyFilter } from './filter';
  // 상세에 다녀와도 조회 조건과 정렬이 남는다
  let applied = emptyFilter();
  let order: { key: string; dir: 'ascending' | 'descending' } = { key: 'arrived', dir: 'descending' };
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { Button } from '../ui/button';
  import { when } from '../screen/time';
  import { call, cohorts as loadCohorts, deadlineFlags, explain, statusNames, users as loadUsers, type Cohort, type Row, type User } from './api';
  import Filters from './Filters.svelte';
  import { query } from './filter';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  let filter = $state({ ...applied });
  let sort = $state.raw(order);
  let rows = $state.raw<Row[]>();
  let cohorts = $state.raw<Cohort[]>([]);
  let users = $state.raw<User[]>([]);
  let error = $state(''), busy = $state(false);

  const cohortName = (id: string | null) => (id ? (cohorts.find((c) => c.id === id)?.name ?? '?') : '미지정');
  const columns: [string, string, (r: Row) => string | number][] = [
    ['date', '탑승일', (r) => r.inspectedAt?.slice(0, 10) ?? ''],
    ['who', '평가자', (r) => r.ownerName ?? '알 수 없음'],
    ['train', '열차', (r) => [r.trainType, r.trainNumber].filter(Boolean).join(' ')],
    ['leg', '구간', (r) => `${r.from ?? '?'} → ${r.to ?? '?'}`],
    ['cohort', '기수', (r) => cohortName(r.cohortId)],
    ['status', '상태', (r) => statusNames[r.status]],
    ['arrived', '서버 도착', (r) => r.latestReceivedAt]
  ];
  const collator = new Intl.Collator('ko', { numeric: true });
  const sorted = $derived.by(() => {
    const value = columns.find((c) => c[0] === sort.key)![2];
    const sign = sort.dir === 'ascending' ? 1 : -1;
    return [...(rows ?? [])].sort((a, b) => sign * collator.compare(String(value(a)), String(value(b))));
  });

  function sortBy(key: string, label: string) {
    sort = order = { key, dir: sort.key === key && sort.dir === 'ascending' ? 'descending' : 'ascending' };
    announcer.say(`${label} ${sort.dir === 'ascending' ? '오름차순' : '내림차순'}으로 정렬했습니다.`);
  }
  async function load() {
    const wanted = { ...filter };
    busy = true;
    error = '';
    try {
      rows = (await call<{ evaluations: Row[] }>('GET', `/review/evaluations${query(wanted)}`)).evaluations;
      applied = wanted;
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
  async function search(event: SubmitEvent) {
    event.preventDefault();
    await load();
    if (!error) announcer.say(`${rows!.length}건을 찾았습니다.`);
  }
  onMount(() => {
    Promise.all([loadCohorts(), loadUsers()]).then(([c, u]) => ([cohorts, users] = [c, u]), (e) => (error = explain(e)));
    void load();
  });
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>평가 목록</h1>
<p class="m-0 text-muted-foreground">한 번이라도 제출한 평가만 보입니다. 작성 중인 내용은 볼 수 없습니다.</p>
<search class="rule">
  <form class="flex flex-col gap-3" onsubmit={search}>
    <Filters bind:filter {cohorts} {users} />
    <Button type="submit" class="self-start" aria-disabled={busy}>조회</Button>
  </form>
</search>
<Problem text={error} />

{#if rows}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="table-wrapper more-hint" tabindex="0" role="region" aria-labelledby="list-caption">
    <table>
      <caption id="list-caption">제출된 평가 {rows.length}건<span class="visually-hidden">. 열 제목을 누르면 정렬합니다.</span></caption>
      <thead>
        <tr>
          <th scope="col">검토</th>
          {#each columns as [key, label] (key)}
            <th scope="col" aria-sort={sort.key === key ? sort.dir : undefined}><button type="button" onclick={() => sortBy(key, label)}>{label}</button></th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each sorted as r (r.id)}
          <tr>
            <td><Button variant="outline" href="#detail/{r.id}">열기<span class="visually-hidden">: {columns[0][2](r)} {r.ownerName}</span></Button></td>
            {#each columns as [key, , value], i (key)}
              {#if i === 0}<th scope="row">{value(r) || '-'}</th>
              {:else}<td>{key === 'arrived' ? when(r.latestReceivedAt) : value(r)}{key === 'status' ? deadlineFlags(r) : ''}</td>{/if}
            {/each}
          </tr>
        {:else}
          <tr><td colspan={columns.length + 1}>조건에 맞는 평가가 없습니다.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if !error}
  <p class="m-0" role="status">불러오는 중…</p>
{/if}

<style>
  /* scrollability-affordance-hints 지침: 옆에 더 있으면 그쪽 가장자리를 흐리게 한다.
     스크롤 구동 애니메이션이 없는 브라우저는 스크롤 막대만 보인다 */
  @property --fade-start { syntax: "<length>"; inherits: false; initial-value: 0px; }
  @property --fade-end { syntax: "<length>"; inherits: false; initial-value: 0px; }
  @supports (animation-timeline: scroll()) {
    .more-hint {
      mask:
        linear-gradient(black, black) no-clip subtract,
        linear-gradient(to right, black, transparent) 0 0 / var(--fade-start) 100% no-repeat no-clip,
        linear-gradient(to right, transparent, black) 100% 0 / var(--fade-end) 100% no-repeat no-clip;
      /* animation 줄임 속성은 빌드가 duration 0s를 채워 넣어 처음부터 끝 상태가 된다. 낱개로 적는다 */
      animation-name: fade-start, fade-end;
      animation-timing-function: linear;
      animation-fill-mode: both;
      animation-timeline: scroll(self inline);
      animation-range: 0 3rem, calc(100% - 3rem) 100%;
      scroll-padding-inline: 3rem;
    }
  }
  @keyframes fade-start { to { --fade-start: 3rem; } }
  @keyframes fade-end { from { --fade-end: 3rem; } }
</style>
