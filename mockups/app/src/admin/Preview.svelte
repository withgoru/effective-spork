<script>
  import { Button } from '$lib/components/ui/button';
  import Tabs from './Tabs.svelte';
  import QuestionView from './QuestionView.svelte';
  let { sections } = $props();
  let picked = $state('');
  const pages = $derived(sections.filter((s) => s.locked || s.questions.length));
  const at = $derived(Math.max(0, pages.findIndex((s) => s.uid === picked)));
  const active = $derived(pages[at]?.uid);
  function go(by, event) {
    picked = pages[at + by].uid;
    event.currentTarget.closest('dialog').scrollTop = 0;
  }
</script>

<Tabs tabs={pages} {active} onselect={(uid) => (picked = uid)} prefix="pv-" label="평가 페이지" />
{#each pages as section (section.uid)}
  <div role="tabpanel" id="pv-panel-{section.uid}" aria-labelledby="pv-tab-{section.uid}" hidden={section.uid === active ? undefined : 'until-found'} onbeforematch={() => (picked = section.uid)}>
    <div class="flex flex-col gap-3 pt-3">
      <h2 class="visually-hidden">{section.name}</h2>
      {#if section.locked}<p class="panel m-0">영수증 사진에서 읽은 승차권 정보를 확인하는 화면입니다.</p>{/if}
      {#each section.questions as question (question.uid)}
        <div class="panel"><QuestionView {question} prefix="pv" /></div>
      {/each}
    </div>
  </div>
{/each}
<div class="mt-3 flex justify-between gap-2">
  <Button variant="outline" disabled={at === 0} onclick={(e) => go(-1, e)}>이전</Button>
  <span class="self-center">{at + 1} / {pages.length}</span>
  <Button disabled={at === pages.length - 1} onclick={(e) => go(1, e)}>다음</Button>
</div>
