<script lang="ts">
  import { onMount } from 'svelte';
  import downloadIcon from 'iconoir/icons/regular/download.svg?raw';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import Icon from '../ui/icon/icon.svelte';
  import { Label } from '../ui/label';
  import { cohorts as loadCohorts, download, explain, users as loadUsers, type Cohort, type User } from './api';
  import Filters from './Filters.svelte';
  import { emptyFilter, query } from './filter';
  import Problem from './Problem.svelte';
  import { announcer, startHere } from './ui.svelte';

  let filter = $state(emptyFilter());
  let crew = $state(false);
  let cohorts = $state.raw<Cohort[]>([]);
  let users = $state.raw<User[]>([]);
  let error = $state(''), busy = $state(false);

  onMount(() => void Promise.all([loadCohorts(), loadUsers()]).then(([c, u]) => ([cohorts, users] = [c, u]), (e) => (error = explain(e))));

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      await download(`/review/export${query(filter, crew ? { includeCrew: 'true' } : {})}`, 'evaluations.xlsx');
      announcer.say('엑셀 파일을 받았습니다.');
    } catch (e) {
      error = explain(e);
    } finally {
      busy = false;
    }
  }
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>내보내기</h1>
<p class="m-0 text-muted-foreground">제출한 평가를 한 건에 한 줄씩 엑셀 파일로 받습니다. 이메일은 넣지 않고, 내보낸 기록이 남습니다.</p>
<form class="rule flex flex-col gap-4" aria-label="내보내기 조건" onsubmit={submit}>
  <Filters bind:filter {cohorts} {users} />
  <div class="check-row"><Checkbox id="x-crew" bind:checked={crew} aria-describedby="crew-hint" /><Label for="x-crew">승무원 성명·인상착의 포함</Label></div>
  <p id="crew-hint" class="m-0 text-muted-foreground">기본은 제외합니다. 필요한 경우에만 선택하세요. 의견 칸에 적은 이름은 거르지 못합니다.</p>
  <Button type="submit" size="lg" aria-disabled={busy}><Icon svg={downloadIcon} />엑셀 파일 받기</Button>
  <p class="m-0 font-bold empty:sr-only" role="status">{busy ? '파일을 만드는 중…' : ''}</p>
</form>
<Problem text={error} />
