<script lang="ts">
  // 일반 설문 하나. 배포 전에는 편집, 배포 뒤에는 고칠 수 없어 마감과 결과만 있다.
  import { onMount } from 'svelte';
  import arrowLeft from 'iconoir/icons/regular/arrow-left.svg?raw';
  import Icon from '../ui/icon/icon.svelte';
  import { call, explain } from './api';
  import { path, type GeneralDetail } from './general';
  import GeneralEditor from './GeneralEditor.svelte';
  import GeneralResults from './GeneralResults.svelte';
  import Problem from './Problem.svelte';
  import { startHere } from './ui.svelte';

  let { id }: { id: string } = $props();
  let detail = $state.raw<GeneralDetail>();
  let error = $state('');

  onMount(() => void call<GeneralDetail>('GET', path(id)).then((found) => (detail = found), (e) => (error = explain(e))));
</script>

<div class="editor">
  <a href="#general" class="back"><Icon svg={arrowLeft} />일반 설문 목록</a>
  <h1 class="m-0" tabindex="-1" {@attach startHere}>{!detail ? '일반 설문' : detail.publishedAt ? detail.title : '일반 설문 편집'}</h1>
  <Problem text={error} />
  {#if detail?.publishedAt}
    <GeneralResults {detail} />
  {:else if detail}
    <GeneralEditor loaded={detail} onpublished={(next) => (detail = next)} />
  {:else if !error}
    <p class="m-0" role="status">불러오는 중…</p>
  {/if}
</div>
