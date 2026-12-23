<script>
  import { tick } from 'svelte';
  import { Button } from '$lib/components/ui/button';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Label } from '$lib/components/ui/label';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { app, go, saved } from '$lib/store.svelte.js';
  import { stages } from '$lib/data.js';
  import Heading from '$lib/components/app/Heading.svelte';
  import Icon from '$lib/components/app/Icon.svelte';
  let summary = $state(), dialog;
  let offline = $state(false); // 시안 데모용
  function send(event) {
    if (event.submitter?.value !== 'send') return;
    if (offline || !navigator.onLine) app.pending = true;
    else app.submitted = true;
  }
  const all = stages.flatMap((s) => [
    ...(s.fields ?? []).map((f) => ({ s, label: f.label, key: f.id, text: true })),
    ...s.items.map((label, i) => ({ s, label, key: `${s.id}-${i}` })),
  ]);
  const missing = $derived(all.filter((q) => q.text ? !app.fields[q.key]?.trim() : !app.answers[q.key] || (app.answers[q.key] === '점검불가' && !app.reasons[q.key]?.trim())));
  const opinionError = $derived(app.tried && !app.opinion.trim());
  async function submit(e) {
    e.preventDefault();
    app.tried = true;
    await tick();
    if (missing.length) summary.focus();
    else if (!app.opinion.trim()) document.getElementById('opinion').focus();
    else dialog.showModal();
  }
  async function fix(q) { app.stage = q.s.id; go('check'); await new Promise((r) => setTimeout(r, 50)); document.getElementById(app.answers[q.key] === '점검불가' ? `${q.key}-reason` : q.key)?.focus(); }
</script>

<Heading>검수와 제출</Heading>

{#if missing.length}
  <div bind:this={summary} tabindex="-1" role="group" aria-labelledby="missing-title" class="flex flex-col gap-2">
    <h2 id="missing-title" class={['with-icon m-0 text-lg', { 'text-destructive': app.tried }]}><Icon name={app.tried ? 'warning-triangle' : 'info-circle'} />빠진 항목 {missing.length}개</h2>
    <ul class="rows" role="list">
      {#each missing as q}
        <li><Button variant="row" size="lg" class="border-b-0" onclick={() => fix(q)}>
          <span class="flex min-w-0 flex-col"><span class="text-sm font-normal text-muted-foreground">{q.s.name}<span class="visually-hidden">: </span></span><span>{q.label}</span></span>
          <Icon name="nav-arrow-right" />
        </Button></li>
      {/each}
    </ul>
  </div>
{:else}
  <p class="with-icon m-0 font-bold"><Icon name="check" />항목 {all.length}개를 모두 채웠습니다.</p>
  {#each stages as s}
    <section class="rule">
      <h2 class="m-0 text-lg">{s.name}</h2>
      <dl class="m-0">
        {#each s.fields ?? [] as f}
          <dt class="mt-3 text-muted-foreground">{f.label}</dt><dd class="m-0 font-bold whitespace-pre-wrap">{app.fields[f.id]}</dd>
        {/each}
        {#each s.items as label, i}
          <dt class="mt-3 text-muted-foreground">{label}</dt><dd class="m-0 font-bold">{app.answers[`${s.id}-${i}`]}</dd>
        {/each}
      </dl>
    </section>
  {/each}
{/if}

<form class="rule flex flex-col gap-4" novalidate onsubmit={submit} aria-label="점검자 의견과 제출">
  <div class="flex flex-col gap-1">
    <Label for="opinion" class="text-base font-bold">점검자 의견 (필수)</Label>
    <p id="opinion-hint" class="m-0 text-muted-foreground">없으면 "의견 없음"이라고 적어 주세요.</p>
    {#if opinionError}<p id="opinion-error" role="alert" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />의견을 적어 주세요.</p>{/if}
    <Textarea id="opinion" name="opinion" rows={4} required bind:value={app.opinion} oninput={saved}
      aria-describedby={opinionError ? 'opinion-hint opinion-error' : 'opinion-hint'} aria-invalid={opinionError ? 'true' : undefined} />
  </div>
  {#if app.submitted}
    <p role="status" class="m-0 flex gap-2 font-bold"><Icon name="check-circle" />제출되었습니다. (시안)</p>
  {:else if app.pending}
    <p role="status" class="m-0 flex gap-2 font-bold"><Icon name="info-circle" />제출 대기: 아직 서버에 없습니다. 통신이 되면 보냅니다. (시안)</p>
  {:else}
    <Button type="submit" size="lg"><Icon name="send" />제출하기</Button>
  {/if}
</form>

<dialog bind:this={dialog} aria-labelledby="submit-title" class="sheet">
  <h1 id="submit-title">평가를 제출할까요?</h1>
  <p>관리자가 확정하기 전까지는 고칠 수 있습니다.</p>
  <form method="dialog" class="mt-4 flex flex-col gap-3" onsubmit={send}>
    <div class="check-row"><Checkbox id="offline" bind:checked={offline} /><Label for="offline">시안 데모: 통신이 끊긴 상태로 제출</Label></div>
    <Button type="submit" value="send" size="lg">제출</Button>
    <Button type="submit" value="cancel" size="lg" variant="outline" autofocus>더 확인하기</Button>
  </form>
</dialog>
