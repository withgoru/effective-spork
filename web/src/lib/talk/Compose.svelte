<script lang="ts" module>
  import type { Ids } from './store';

  /** '보내기'를 눌렀으나 아직 저장하지 못한 것의 ID. 화면을 옮겼다 와도 같은 것을 쓴다 */
  const unqueued = new Map<string, Ids>();
  /** 지금 떠 있는 글 칸. 저장이 되면 그 칸을 비운다 */
  const boxes = new Map<string, (ids: Ids, written: string) => void>();
</script>

<script lang="ts">
  // 쓰는 글은 입력할 때마다 계정의 저장소에 둔다. 화면을 옮기거나 앱이 꺼져도 남는다.
  import { onMount, tick } from 'svelte';
  import sendIcon from 'iconoir/icons/regular/send.svg?raw';
  import { savedText } from '../questions/text';
  import { run } from '../sync/scheduler';
  import { save } from '../screen/writes';
  import { announcer } from '../staff/ui.svelte';
  import { Button } from '../ui/button';
  import { Checkbox } from '../ui/checkbox';
  import Icon from '../ui/icon/icon.svelte';
  import { Input } from '../ui/input';
  import { Label } from '../ui/label';
  import { NativeSelect } from '../ui/native-select';
  import { Textarea } from '../ui/textarea';
  import { getDraft, newIds, saveDraft, toKorea, type Draft, type Person } from './store';

  type Props = {
    /** 저장하는 이름. 계정의 저장소 안에서 글 하나를 가리킨다 */
    name: string;
    label?: string;
    titled?: boolean;
    importantLabel?: string;
    /** 발행 시각 칸을 둔다 */
    schedulable?: boolean;
    reconfirmLabel?: string;
    /** 저장해 둔 글이 없을 때 채울 값(고치는 공지) */
    start?: Draft;
    people?: Person[];
    max?: number;
    rows?: number;
    send?: string;
    /** 보내기 전에 묻는다. false면 그만둔다 */
    confirm?: (draft: Required<Draft>) => Promise<boolean>;
    /**
     * 누를 때 부른다. 보낼 것으로 옮기는 쓰기를 돌려주며, 그 쓰기의 Promise는 storage/keys.ts의 keyed다.
     * 다시 저장은 화면을 옮긴 뒤에도 하므로, 받는 곳처럼 화면에 따라 바뀌는 값은 여기에서 잡아 둔다.
     */
    onsend: (draft: Required<Draft>, ids: Ids) => () => Promise<unknown>;
    onsent?: (ids: Ids) => void;
  };
  let { name, label = '내용', titled = false, importantLabel, schedulable = false, reconfirmLabel, start, people, max = 4000, rows = 5, send = '보내기', confirm, onsend, onsent }: Props = $props();
  const uid = $props.id();

  let title = $state(''), body = $state(''), important = $state(false), evaluatorId = $state('');
  let at = $state(''), reconfirm = $state(false), revision = 0;
  const earliest = toKorea(Date.now());
  /** 저장해 둔 글. 칸에는 defaultValue로만 채워 한글 조합을 건드리지 않는다 */
  let initial = $state.raw<Draft>({});
  let ready = $state(false), busy = $state(false), unread = $state(false);
  let form: HTMLFormElement;

  /** 저장해 둔 글을 읽기 전에는 칸을 잠근다. 빈 칸에 쓰면 저장해 둔 글을 덮는다 */
  function load() {
    unread = false;
    getDraft(name).then((saved) => {
      const draft = saved ?? start;
      initial = draft ?? {};
      at = draft?.at ?? '';
      reconfirm = !!draft?.reconfirm;
      revision = draft?.revision ?? 0;
      title = draft?.title ?? '';
      body = draft?.body ?? '';
      important = !!draft?.important;
      evaluatorId = draft?.evaluatorId ?? '';
      ready = true;
    }, () => (unread = true));
  }
  onMount(() => {
    load();
    const box = async (ids: Ids, written: string) => {
      // 그사이 더 쓴 글은 비우지 않는다
      if (JSON.stringify(values()) !== written) return;
      title = body = at = '';
      important = reconfirm = false;
      initial = {};
      await tick();
      form?.reset();
      onsent?.(ids);
    };
    boxes.set(name, box);
    return () => {
      if (boxes.get(name) === box) boxes.delete(name);
    };
  });

  // 칸이 없으면 값도 없다. 예약한 공지가 고치는 동안 발행되면 시각 칸이 사라진다
  const values = () => ({ title, body, important, evaluatorId, at: schedulable ? at : '', reconfirm: !!reconfirmLabel && reconfirm, revision });
  function keep() {
    if (!ready) return;
    const draft = values();
    void save(() => saveDraft(name, draft));
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    // 공백만 있으면 빈 것으로 본다. required는 공백을 통과시킨다
    const blank = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-text]')].find((f) => !f.value.trim());
    if (blank) {
      blank.value = '';
      blank.dispatchEvent(new Event('input', { bubbles: true }));
      form.reportValidity();
      return;
    }
    if (busy || (confirm && !(await confirm(values())))) return;
    busy = true;
    await queue(name, values(), unqueued.get(name) ?? newIds(), onsend);
    busy = false;
  }

  /**
   * 보낼 것으로 옮긴다. 실패하면 저장 경고의 '다시 저장'이 같은 쓰기를 다시 하므로,
   * 성공했을 때 할 일은 쓰기에 붙여 둔다. 그때 이 칸은 없을 수도 있다.
   */
  async function queue(box: string, written: Required<Draft>, ids: Ids, onsend: Props['onsend']) {
    unqueued.set(box, ids);
    const send = onsend(written, ids);
    const write = () => {
      const writing = send();
      writing.then(() => {
        unqueued.delete(box);
        boxes.get(box)?.(ids, JSON.stringify(written));
        announcer.say(navigator.onLine ? '보내는 중입니다.' : '휴대폰에 저장했습니다. 연결되면 보냅니다.');
        void run();
      }, () => announcer.say('휴대폰에 저장하지 못했습니다. 글은 지우지 마세요.'));
      return writing;
    };
    await save(write);
  }
</script>

<form bind:this={form} class="flex flex-col gap-4" onsubmit={submit} oninput={keep}>
  <!-- 알림 영역은 내용이 바뀌기 전부터 있어야 읽힌다 -->
  <div role="alert" class="empty:sr-only">
    {#if unread}
      <p class="m-0 font-bold text-destructive">쓰던 글을 읽지 못했습니다. 글을 덮지 않도록 칸을 잠갔습니다.</p>
      <Button variant="outline" class="mt-2" onclick={load}>다시 읽기</Button>
    {/if}
  </div>
  {#if people}
    <div class="flex flex-col gap-2">
      <label class="font-bold" for="{uid}-to">받는 사람 (필수)</label>
      <NativeSelect id="{uid}-to" required disabled={!ready} value={evaluatorId} oninput={(e) => (evaluatorId = e.currentTarget.value)}>
        <option value="">고르세요</option>
        {#each people as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </NativeSelect>
    </div>
  {/if}
  {#if titled}
    <div class="flex flex-col gap-2">
      <label class="font-bold" for="{uid}-title">제목 (필수)</label>
      <Input id="{uid}-title" data-text required maxlength={200} disabled={!ready} autocomplete="off" {@attach savedText(initial.title)} oninput={(e) => (title = e.currentTarget.value)} />
    </div>
  {/if}
  <div class="flex flex-col gap-2">
    <label class="font-bold" for="{uid}-body">{label} (필수)</label>
    <Textarea id="{uid}-body" data-text required maxlength={max} {rows} class="min-h-28" disabled={!ready} {@attach savedText(initial.body)} oninput={(e) => (body = e.currentTarget.value)} />
  </div>
  {#if importantLabel}
    <div class="check-row">
      <Checkbox id="{uid}-important" disabled={!ready} bind:checked={important} onCheckedChange={keep} />
      <Label for="{uid}-important">{importantLabel}</Label>
    </div>
  {/if}
  {#if reconfirmLabel}
    <div class="check-row">
      <Checkbox id="{uid}-reconfirm" disabled={!ready} bind:checked={reconfirm} onCheckedChange={keep} />
      <Label for="{uid}-reconfirm">{reconfirmLabel}</Label>
    </div>
  {/if}
  {#if schedulable}
    <div class="flex flex-col gap-2">
      <label class="font-bold" for="{uid}-at">발행 예약 (한국 시간)</label>
      <p id="{uid}-at-hint" class="m-0 text-muted-foreground">비우면 보내는 즉시 보입니다.</p>
      <Input id="{uid}-at" type="datetime-local" min={earliest} max="9999-12-31T23:59" disabled={!ready} aria-describedby="{uid}-at-hint" {@attach savedText(initial.at)} oninput={(e) => (at = e.currentTarget.value)} />
    </div>
  {/if}
  <Button type="submit" size="lg" disabled={!ready || busy}><Icon svg={sendIcon} />{schedulable && at ? '예약하기' : send}</Button>
</form>
