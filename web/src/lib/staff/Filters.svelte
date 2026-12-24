<script lang="ts">
  // 평가 목록과 내보내기가 같은 조건을 쓴다. forms 지침: 고르는 것만으로 조회하지 않는다.
  import { Input } from '../ui/input';
  import { NativeSelect } from '../ui/native-select';
  import { routes } from '../survey/ticket';
  import { roleNames, statusNames, type Cohort, type User } from './api';
  import type { Filter } from './filter';

  let { filter = $bindable(), cohorts, users }: { filter: Filter; cohorts: Cohort[]; users: User[] } = $props();
  const uid = $props.id();
</script>

<div class="fields">
  <div class="field"><label for="{uid}-cohort">기수</label>
    <NativeSelect id="{uid}-cohort" value={filter.cohortId} onchange={(e) => (filter.cohortId = e.currentTarget.value)}>
      <option value="">전체</option>{#each cohorts as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
    </NativeSelect></div>
  <div class="field"><label for="{uid}-owner">평가자</label>
    <NativeSelect id="{uid}-owner" value={filter.ownerId} onchange={(e) => (filter.ownerId = e.currentTarget.value)}>
      <option value="">전체</option>{#each users as u (u.id)}<option value={u.id}>{u.name}{u.role === 'evaluator' ? '' : ` (${roleNames[u.role]})`}</option>{/each}
    </NativeSelect></div>
  <div class="field"><label for="{uid}-status">상태</label>
    <NativeSelect id="{uid}-status" value={filter.status} onchange={(e) => (filter.status = e.currentTarget.value)}>
      <option value="">전체</option>{#each Object.entries(statusNames) as [value, label] (value)}<option {value}>{label}</option>{/each}
    </NativeSelect></div>
  <div class="field"><label for="{uid}-route">노선</label>
    <NativeSelect id="{uid}-route" value={filter.route} onchange={(e) => (filter.route = e.currentTarget.value)}>
      <option value="">전체</option>{#each routes as r (r)}<option>{r}</option>{/each}
    </NativeSelect></div>
  <div class="field"><label for="{uid}-from">탑승일 시작</label><Input id="{uid}-from" type="date" value={filter.from} oninput={(e) => (filter.from = e.currentTarget.value)} /></div>
  <div class="field"><label for="{uid}-to">탑승일 끝</label><Input id="{uid}-to" type="date" value={filter.to} oninput={(e) => (filter.to = e.currentTarget.value)} /></div>
</div>
