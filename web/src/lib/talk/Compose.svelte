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
  import { getDraft, saveDraft, type Draft, type Person } from './store';

  type Props = {
    /** 저장하는 이름. 계정의 저장소 안에서 글 하나를 가리킨다 */
    name: string;
    label?: string;
    titled?: boolean;
    importantLabel?: string;
    people?: Person[];
    max?: number;
    rows?: number;
    send?: string;
    /** 보내기 전에 묻는다. false면 그만둔다 */
    confirm?: () => Promise<boolean>;
    /** 보낼 것으로 옮기는 쓰기를 시작해 그 Promise(storage/keys.ts의 keyed)를 돌려준다 */
    onsend: (draft: Required<Draft>) => Promise<unknown>;
    onsent?: () => void;
  };
  let { name, label = '내용', titled = false, importantLabel, people, max = 4000, rows = 5, send = '보내기', confirm, onsend, onsent }: Props = $props();
  const uid = $props.id();

  let title = $state(''), body = $state(''), important = $state(false), evaluatorId = $state('');
  /** 저장해 둔 글. 칸에는 defaultValue로만 채워 한글 조합을 건드리지 않는다 */
  let initial = $state.raw<Draft>({});
  let ready = $state(false), busy = $state(false);
  let form: HTMLFormElement;

  onMount(() => {
    getDraft(name).then((draft) => {
      initial = draft ?? {};
      title = draft?.title ?? '';
      body = draft?.body ?? '';
      important = !!draft?.important;
      evaluatorId = draft?.evaluatorId ?? '';
      ready = true;
    }, () => (ready = true));
  });

  const values = () => ({ title, body, important, evaluatorId });
  function keep() {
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
    if (busy || (confirm && !(await confirm()))) return;
    busy = true;
    const written = values();
    const queued = await save(() => onsend(written));
    busy = false;
    if (!queued.ok) return void announcer.say('휴대폰에 저장하지 못했습니다. 글은 지우지 마세요.');
    title = body = '';
    important = false;
    initial = {};
    await tick();
    form.reset();
    announcer.say(navigator.onLine ? '보내는 중입니다.' : '휴대폰에 저장했습니다. 연결되면 보냅니다.');
    void run();
    onsent?.();
  }
</script>

<form bind:this={form} class="flex flex-col gap-4" onsubmit={submit} oninput={keep}>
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
      <Checkbox id="{uid}-important" bind:checked={important} onCheckedChange={keep} />
      <Label for="{uid}-important">{importantLabel}</Label>
    </div>
  {/if}
  <Button type="submit" size="lg" disabled={!ready || busy}><Icon svg={sendIcon} />{send}</Button>
</form>
