<script lang="ts">
  // 화면 설정(#63)과 머리글의 밝기 전환(#67). 화면만 바꾸고 평가 내용은 건드리지 않는다.
  import { onMount } from 'svelte';
  import moonIcon from 'iconoir/icons/regular/half-moon.svg?raw';
  import sunIcon from 'iconoir/icons/regular/sun-light.svg?raw';
  import settingsIcon from 'iconoir/icons/regular/settings.svg?raw';
  import { Button } from '../ui/button';
  import { Dialog } from '../ui/dialog';
  import Icon from '../ui/icon/icon.svelte';
  import { Label } from '../ui/label';
  import * as RadioGroup from '../ui/radio-group';

  const uid = $props.id();
  const themes = [['system', '시스템'], ['light', '밝게'], ['dark', '어둡게']];
  const sizes = [['normal', '보통'], ['large', '크게'], ['xlarge', '아주 크게']];
  let dialog: Dialog;
  let element = $state<HTMLDialogElement>();
  let theme = $state('system');
  let text = $state('large');
  const headerButton = 'min-w-12 flex-col gap-0 px-2 py-1 text-sm leading-tight @max-[20.5em]/bar:px-1.5';

  /** app.html이 이미 적용한 상태를 읽는다 */
  function read() {
    const scheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content;
    theme = scheme === 'light' || scheme === 'dark' ? scheme : 'system';
    text = document.documentElement.dataset.text!;
  }

  /** 창이 열려 있는 동안에는 창의 글자 크기를 고정한다. 창이 커지면 누르던 자리에 다른 항목이 온다(#71). */
  function open() {
    element!.style.setProperty('--ts', getComputedStyle(document.documentElement).getPropertyValue('--ts'));
    dialog.show();
  }

  /** 기본값은 저장하지 않는다. 저장이 막혀 있어도 이번에는 적용한다. */
  function change() {
    window.applyDisplay(theme, text);
    for (const [key, value, fallback] of [['display-theme', theme, 'system'], ['display-text', text, 'large']]) {
      try {
        localStorage.removeItem(key); // 접두사가 없던 때의 값이 남아 되살아나지 않게
        if (value === fallback) localStorage.removeItem(`effective-spork-${key}`);
        else localStorage.setItem(`effective-spork-${key}`, value);
      } catch {}
    }
  }

  /** 지금 보이는 밝기의 반대로. 휴대폰 설정과 같아지면 저장하지 않고 '시스템'으로 돌아간다(dark-mode-toggle 지침). */
  function toggle() {
    const system = matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = theme === 'system' ? system : theme === 'dark';
    theme = !dark === system ? 'system' : dark ? 'light' : 'dark';
    change();
  }

  onMount(() => {
    read();
    // 다른 탭에서 바꾼 설정을 따른다
    const sync = (e: StorageEvent) => {
      if (e.key && !e.key.startsWith('effective-spork-display-')) return;
      window.applyDisplay(...window.storedDisplay());
      read();
    };
    addEventListener('storage', sync);
    return () => removeEventListener('storage', sync);
  });
</script>

<!-- 머리글 버튼: 아이콘 아래 짧은 글자. 글자에 비해 좁은 머리글(20.5em 미만)에서는 '화면 설정'의 아이콘을 빼고 두 줄로 쓴다 -->
<div class="flex items-stretch gap-2">
  <!-- 보이는 글자가 할 일이다. 두 상태를 모두 두고 CSS로 고르므로 휴대폰 설정이 바뀌어도 맞는다 -->
  <Button variant="outline" class={headerButton} onclick={toggle}>
    <span class="contents dark:hidden"><Icon svg={moonIcon} />어둡게</span>
    <span class="hidden dark:contents"><Icon svg={sunIcon} />밝게</span>
    <span class="sr-only">바꾸기</span>
  </Button>
  <Button variant="outline" class="{headerButton} @max-[20.5em]/bar:w-[3.5em] @max-[20.5em]/bar:[&_.icon]:hidden" aria-haspopup="dialog" onclick={open}>
    <Icon svg={settingsIcon} />화면 설정
  </Button>
</div>

{#snippet option(group: string, value: string, label: string)}
  <div class="check-row">
    <RadioGroup.Item id="{uid}-{group}-{value}" {value} />
    <Label for="{uid}-{group}-{value}">
      <span>
        {label}
        {#if value === 'system'}
          <span class="system-light text-sm font-normal text-muted-foreground">(지금 밝게)</span>
          <span class="system-dark text-sm font-normal text-muted-foreground">(지금 어둡게)</span>
        {/if}
      </span>
    </Label>
  </div>
{/snippet}

<Dialog bind:this={dialog} bind:ref={element} closedby="any" title="화면 설정">
  <h2 id="{uid}-theme" class="mb-1 text-lg">화면 밝기</h2>
  <RadioGroup.Root bind:value={theme} onValueChange={change} aria-labelledby="{uid}-theme">
    {#each themes as [value, label] (value)}{@render option('theme', value, label)}{/each}
  </RadioGroup.Root>
  <h2 id="{uid}-text" class="rule mb-1 text-lg">글자 크기</h2>
  <RadioGroup.Root bind:value={text} onValueChange={change} aria-labelledby="{uid}-text">
    {#each sizes as [value, label] (value)}{@render option('text', value, label)}{/each}
  </RadioGroup.Root>
  <form method="dialog" class="mt-3">
    <Button type="submit" size="lg" class="w-full">닫기</Button>
  </form>
</Dialog>
