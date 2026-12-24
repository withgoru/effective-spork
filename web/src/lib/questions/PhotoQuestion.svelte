<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import { Button } from '../ui/button';
  import Icon from '../ui/icon/icon.svelte';
  import cameraIcon from 'iconoir/icons/regular/camera.svg?raw';
  import trashIcon from 'iconoir/icons/regular/trash.svg?raw';

  type Props = {
    id: string;
    label: string;
    hint?: string;
    required: boolean;
    photos: { id: string; size: number; type: string }[];
    load: (id: string) => Promise<Blob | undefined>;
    onadd: (file: File) => Promise<void>;
    onremove: (id: string) => void;
  };
  let { id, label, hint, required, photos, load, onadd, onremove }: Props = $props();

  const MAX = 5;
  let busy = $state(false);
  let notice = $state('');
  let count: HTMLElement;
  let picker: HTMLInputElement;
  let trigger = $state<HTMLElement | null>(null);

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
    // 고르기 버튼은 저장하는 동안 꺼져 초점을 잃는다. 그사이 다른 곳으로 옮기지 않았으면 결과로 옮긴다
    await tick();
    if ([null, document.body, trigger].includes(document.activeElement as HTMLElement | null)) count.focus();
  }

  let dialog: HTMLDialogElement;
  let pending = $state.raw<{ id: string; no: number; size: number }>();

  function ask(photo: Props['photos'][number], no: number) {
    notice = '';
    pending = { id: photo.id, no, size: photo.size };
    dialog.showModal();
  }

  function remove() {
    if (!pending) return;
    const photoId = pending.id;
    dialog.close();
    onremove(photoId);
    count.focus(); // 누른 버튼이 사라지므로 초점을 남길 곳으로 옮긴다
  }

  const megabytes = (size: number) => `${(size / 1024 / 1024).toFixed(1)}MB`;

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

<div class="flex flex-col gap-3">
  <p class="m-0 text-lg font-semibold" id="{id}-label">{label}{#if required}<span class="visually-hidden"> (필수)</span>{:else}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{/if}</p>
  {#if hint}<p class="m-0 text-sm text-muted-foreground">{hint}</p>{/if}
  <!-- 파일 입력칸의 버튼 글자는 브라우저 언어를 따르므로 숨기고 한국어 버튼으로 연다 -->
  <input {id} type="file" accept="image/*" multiple hidden bind:this={picker} onchange={pick} />
  <Button bind:ref={trigger} size="lg" variant="outline" disabled={busy || photos.length >= MAX} aria-describedby="{id}-label {id}-count" onclick={() => picker.click()}><Icon svg={cameraIcon} />사진 고르기</Button>
  <p id="{id}-count" class="m-0" tabindex="-1" bind:this={count}>저장한 사진 {photos.length}장 (최대 {MAX}장)</p>
  <!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
  <p class="m-0 font-bold text-destructive empty:sr-only" role="status">{notice}</p>
  <ul class="m-0 flex list-none flex-col gap-3 p-0 empty:hidden" role="list">
    {#each photos as photo, i (photo.id)}
      {const photoId = $derived(photo.id)}
      <li class="flex flex-wrap items-center gap-3">
        <span class="photo">
          <img class="h-24 w-24 rounded-lg object-cover" alt="저장한 사진 {i + 1}" {@attach preview(photoId)} />
          <span class="photo-failed text-sm">미리보기 없음</span>
        </span>
        <span class="text-sm">{megabytes(photo.size)}</span>
        <Button variant="outline" aria-haspopup="dialog" class="ms-auto" onclick={() => ask(photo, i + 1)}><Icon svg={trashIcon} />삭제<span class="visually-hidden"> 사진 {i + 1}</span></Button>
      </li>
    {/each}
  </ul>
</div>

  <!-- 되돌릴 수 없는 삭제라서 확인한다. 초점과 눈에 띄는 색은 취소에 둔다 -->
  <dialog
    bind:this={dialog}
    class="sheet"
    aria-labelledby="{id}-confirm-title"
    aria-describedby="{id}-confirm-text"
    onclose={() => (pending = undefined)}
  >
    <div class="flex flex-col gap-3">
      <h1 id="{id}-confirm-title" class="m-0 text-xl">이 사진을 삭제할까요?</h1>
      {#if pending}
        <span class="photo self-center">
          <img class="h-40 w-40 rounded-lg object-cover" alt="삭제할 사진 {pending.no}" {@attach preview(pending.id)} />
          <span class="photo-failed text-sm">미리보기 없음</span>
        </span>
      {/if}
      <p id="{id}-confirm-text" class="m-0">
        {#if pending}<span class="block">사진 {pending.no} ({megabytes(pending.size)})</span>{/if}삭제하면 되돌릴 수 없습니다.
      </p>
      <Button size="lg" autofocus onclick={() => dialog.close()}>취소</Button>
      <Button size="lg" variant="destructive" onclick={remove}>삭제하기</Button>
    </div>
  </dialog>
