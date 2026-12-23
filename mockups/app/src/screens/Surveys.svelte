<script>
  // 익명 설문: 초안은 이 휴대폰에만 저장, 제출 뒤에는 고칠 수 없다
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { RadioGroup, RadioGroupItem } from '$lib/components/ui/radio-group';
  import { Label } from '$lib/components/ui/label';
  import Icon from '$lib/components/app/Icon.svelte';
  import { app, saved } from '$lib/store.svelte.js';
  const KEY = 'ktx-mockup-survey';
  function read() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
  let data = $state(read() ?? { happy: '', good: [], say: '', done: false });
  let open = $state(false), tried = $state(false), dialog;
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 저장이 막힌 환경 */ } };
  const changed = () => { persist(); saved(); };

  async function show(next) { open = next; window.scrollTo(0, 0); await tick(); document.querySelector('main h1')?.focus(); }
  async function submit(event) {
    event.preventDefault();
    tried = true;
    if (!data.happy) {
      await tick();
      // 오류 문구가 상단 바에 가리지 않게 문항 전체를 화면 가운데로
      const first = document.getElementById('happy-0');
      first.focus({ preventScroll: true });
      return first.closest('fieldset').scrollIntoView({ block: 'center' });
    }
    dialog.showModal();
  }
  async function send(event) {
    if (event.submitter?.value !== 'ok') return;
    data.done = true;
    persist();
    app.status = '';
    await show(true);
    app.status = '제출했습니다';
  }
</script>

{#if !open}
  <h1 tabindex="-1">설문</h1>
  <ul class="rows" role="list">
    <li><Button variant="row" size="lg" class="border-b-0 py-3" onclick={() => show(true)}>
      <span class="flex min-w-0 flex-col"><span class="text-lg">중간 만족도 조사</span><span class="text-sm font-normal text-muted-foreground">{data.done ? '✓ 제출함' : '아직 답하지 않았습니다'} · 익명 · 12월 31일까지</span></span>
      <Icon name="nav-arrow-right" />
    </Button></li>
  </ul>
{:else}
  <Button variant="ghost" class="self-start" onclick={() => show(false)}><Icon name="arrow-left" />설문 목록</Button>
  <h1 tabindex="-1">중간 만족도 조사</h1>
  {#if data.done}
    <p class="rule with-icon m-0 font-bold"><Icon name="check-circle" />제출했습니다. 익명 설문은 다시 보거나 고칠 수 없습니다.</p>
  {:else}
    <p class="rule with-icon m-0 font-bold"><Icon name="info-circle" />관리자에게 이름이 표시되지 않습니다. 작성 중인 내용은 이 휴대폰에만 저장됩니다.</p>
    <p class="m-0">활동에 대한 의견을 듣기 위한 설문입니다. 2분이면 됩니다.</p>
    <form class="flex flex-col gap-4" novalidate onsubmit={submit} aria-label="중간 만족도 조사" oninput={changed}>
      <fieldset class="rating rule" aria-describedby={tried && !data.happy ? 'happy-error' : undefined}>
        <legend id="happy-legend">활동에 만족하시나요? <span class="text-sm font-normal">(필수)</span></legend>
        {#if tried && !data.happy}<p id="happy-error" class="with-icon m-0 font-bold text-destructive"><Icon name="warning-triangle" />하나를 골라 주세요.</p>{/if}
        <RadioGroup aria-labelledby="happy-legend" required bind:value={data.happy} onValueChange={changed}>
          {#each ['만족', '보통', '불만족'] as o, i}
            <div class="check-row"><RadioGroupItem id="happy-{i}" value={o} /><Label for="happy-{i}">{o}</Label></div>
          {/each}
        </RadioGroup>
      </fieldset>
      <fieldset class="rating rule">
        <legend>좋았던 점 (여러 개 고를 수 있습니다)</legend>
        {#each ['안내와 교육', '활동 일정', '앱 사용'] as o, i}
          <div class="check-row">
            <Checkbox id="good-{i}" checked={data.good.includes(o)} onCheckedChange={(on) => { data.good = on ? [...data.good, o] : data.good.filter((x) => x !== o); changed(); }} />
            <Label for="good-{i}">{o}</Label>
          </div>
        {/each}
      </fieldset>
      <div class="rule flex flex-col gap-2">
        <label class="font-bold" for="say">하고 싶은 말</label>
        <Textarea id="say" name="say" rows={4} bind:value={data.say} />
      </div>
      <Button type="submit" size="lg"><Icon name="send" />제출하기</Button>
    </form>
  {/if}
{/if}

<dialog bind:this={dialog} aria-labelledby="sv-title" class="sheet">
  <h1 id="sv-title">설문을 제출할까요?</h1>
  <p>제출한 뒤에는 고칠 수 없습니다.</p>
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={send}>
    <Button type="submit" value="ok" size="lg">제출</Button>
    <Button type="submit" value="cancel" size="lg" variant="outline" autofocus>더 확인하기</Button>
  </form>
</dialog>
