<script lang="ts">
  // 평가자 화면들(입력, 로그인, 공지·문의·설문)의 머리글.
  // size-aware-styling, respect-os-text-scale 지침: 배치는 머리글의 폭을 글자 크기(em)로 잰 컨테이너 쿼리가 고른다.
  //   20em 이상: 이름 아래에 상태, 오른쪽에 버튼
  //   16em~20em: 이름과 버튼이 한 줄, 상태가 다음 줄 전체
  //   16em 미만: 이름이 한 줄, 상태와 버튼이 다음 줄
  import { getContext, type Snippet } from 'svelte';
  import { SERVICE_NAME } from '../name';
  import DisplaySettings from './DisplaySettings.svelte';
  import SkipLink from './SkipLink.svelte';

  /** reserve: 상태가 아직 없어도 한 줄을 비워 두어, 첫 저장 때 화면이 밀리지 않게 한다 */
  let { status, reserve = false }: { status?: Snippet; reserve?: boolean } = $props();
  /** 관리 화면 안에서는 그 머리글에 이미 건너뛰기 링크가 있다 */
  const skipped = getContext<boolean>('skip-link');
</script>

<header class="@container/bar sticky top-0 z-[1] border-b border-[var(--silver)] bg-background pt-[env(safe-area-inset-top)]">
  {#if !skipped}<SkipLink />{/if}
  <div class="safe-x mx-auto grid min-h-16 max-w-xl grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 py-1">
    <p class={['m-0 font-bold @max-[16em]/bar:col-span-2', !status && '@min-[16em]/bar:row-span-2']}>{SERVICE_NAME}{#if !__SYNC__} <span class="text-sm font-normal text-muted-foreground">시험판</span>{/if}</p>
    {#if status}
      <div class={['col-start-1 row-start-2 max-w-full justify-self-start text-sm @min-[16em]/bar:@max-[20em]/bar:col-span-2', reserve && 'min-h-[1lh]']}>
        {@render status()}
      </div>
    {/if}
    <div class={['col-start-2 row-span-2 row-start-1 @max-[16em]/bar:row-span-1 @max-[16em]/bar:row-start-2', status && '@max-[20em]/bar:row-span-1']}>
      <DisplaySettings />
    </div>
  </div>
</header>
