<script lang="ts">
  import { untrack } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import { Button } from '../ui/button';

  type Props = {
    id: string;
    label: string;
    required: boolean;
    photos: { id: string; size: number; type: string }[];
    load: (id: string) => Promise<Blob | undefined>;
    onadd: (file: File) => Promise<void>;
    onremove: (id: string) => void;
  };
  let { id, label, required, photos, load, onadd, onremove }: Props = $props();

  const MAX = 5;
  let busy = $state(false);
  let notice = $state('');
  let count: HTMLElement;

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const input = e.currentTarget;
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    const taken = files.slice(0, Math.max(0, MAX - photos.length));
    const ignored = files.length - taken.length;
    let failed = 0;
    busy = true;
    notice = '';
    for (const file of taken) {
      try {
        await onadd(file);
      } catch {
        failed++;
      }
    }
    busy = false;
    input.value = '';
    notice = [
      ignored && `사진은 ${MAX}장까지입니다. 고른 ${files.length}장 중 ${ignored}장은 넣지 않았습니다.`,
      failed && `${failed}장을 저장하지 못했습니다. 다시 골라 주세요.`
    ].filter(Boolean).join(' ');
  }

  function remove(photoId: string) {
    notice = '';
    onremove(photoId);
    count.focus(); // 누른 버튼이 사라지므로 초점을 남길 곳으로 옮긴다
  }

  // 저장소에서 읽어 보여준다: 화면에 보이면 저장돼 있다는 뜻
  const preview = (photoId: string): Attachment<HTMLImageElement> => (img) => {
    let url = '';
    let gone = false;
    const failed = () => img.parentElement?.setAttribute('data-failed', '');
    untrack(() => load(photoId)).then((blob) => {
      if (gone) return;
      if (blob) img.src = url = URL.createObjectURL(blob);
      else failed();
    }, failed);
    img.addEventListener('error', failed);
    return () => {
      gone = true;
      img.removeEventListener('error', failed);
      URL.revokeObjectURL(url);
    };
  };
</script>

<div class="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
  <label class="font-bold" for={id}>{label} {#if required}<span class="text-sm font-normal text-muted-foreground">(필수)</span>{/if}</label>
  <input class="field" {id} type="file" accept="image/*" multiple disabled={busy || photos.length >= MAX} aria-describedby="{id}-count" onchange={pick} />
  <p id="{id}-count" class="m-0" tabindex="-1" bind:this={count}>저장한 사진 {photos.length}장 (최대 {MAX}장)</p>
  <!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
  <p class="m-0 font-bold text-destructive empty:sr-only" role="status">{notice}</p>
  <ul class="m-0 flex list-none flex-col gap-3 p-0" role="list">
    {#each photos as photo, i (photo.id)}
      {const photoId = $derived(photo.id)}
      <li class="flex flex-wrap items-center gap-3">
        <span class="photo">
          <img class="h-24 w-24 rounded-lg border border-border object-cover" alt="저장한 사진 {i + 1}" {@attach preview(photoId)} />
          <span class="photo-failed text-sm">미리보기 없음</span>
        </span>
        <span class="text-sm">{(photo.size / 1024 / 1024).toFixed(1)}MB</span>
        <Button variant="outline" onclick={() => remove(photoId)}>삭제<span class="visually-hidden"> 사진 {i + 1}</span></Button>
      </li>
    {/each}
  </ul>
</div>
