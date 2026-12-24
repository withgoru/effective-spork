<script lang="ts">
  // 평가자의 공지 모아보기(시안 screens/Notices)
  import checkIcon from 'iconoir/icons/regular/check-circle.svg?raw';
  import warningIcon from 'iconoir/icons/regular/warning-triangle.svg?raw';
  import { run } from '../sync/scheduler';
  import { announcer, startHere } from '../staff/ui.svelte';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import PushSetting from '../push/PushSetting.svelte';
  import Fresh from './Fresh.svelte';
  import { live } from './live.svelte';
  import { confirmRead, fetchNotices, notices, shortTime } from './store';

  const list = live(() => notices);
  async function read(id: string, revision?: number) {
    await confirmRead(id, revision);
    announcer.say('확인했다고 알립니다.');
    document.getElementById(`notice-${id}`)?.focus();
    void run();
  }
</script>

<h1 class="m-0" tabindex="-1" {@attach startHere}>공지사항</h1>
<Fresh fetch={fetchNotices} every={60_000} />
<PushSetting />
<ul class="m-0 flex list-none flex-col border-t border-[var(--silver)] p-0" role="list">
  {#each list.value ?? [] as n (n.id)}
    <li class="border-b border-[var(--silver)] py-4">
      <h2 id="notice-{n.id}" tabindex="-1" class="m-0 text-lg">{n.title}</h2>
      <p class={['with-icon m-0 text-sm', n.important && !n.readAt ? 'font-bold' : 'text-muted-foreground']}>
        {#if n.important && !n.readAt}<Icon svg={warningIcon} />{:else if n.readAt}<Icon svg={checkIcon} />{/if}
        <span>{n.important ? '중요 · ' : ''}{n.readAt ? '확인함' : '확인 전'} · {shortTime(n.createdAt)}{n.editedAt ? ' · 수정됨' : ''}</span>
      </p>
      <p class="mb-0 whitespace-pre-line">{n.body}</p>
      {#if !n.readAt}
        <Button size="lg" variant={n.important ? 'default' : 'outline'} class="mt-3 w-full" onclick={() => read(n.id, n.revision)}>
          <Icon svg={checkIcon} />확인했습니다<span class="sr-only">: {n.title}</span>
        </Button>
      {/if}
    </li>
  {:else}
    <li class="py-3">아직 공지가 없습니다.</li>
  {/each}
</ul>
