<script lang="ts">
  // 모든 창의 바탕(dialog 지침): 네이티브 modal, 제목(h1)으로 이름.
  import type { Snippet } from 'svelte';
  import { announcer } from '../../staff/ui.svelte';

  type Props = {
    title: string;
    children: Snippet;
    /** 관리 화면의 넓은 창 */
    wide?: boolean;
    describedby?: string;
    /** 'any': 배경을 눌러도 닫힌다 */
    closedby?: 'any';
    /** 어떻게 닫혔든 부른다. 버튼이 아니라 Esc 등으로 닫으면 ''이다 */
    onclose?: (value: string) => void;
    ref?: HTMLDialogElement;
  };
  let { title, children, wide, describedby, closedby, onclose, ref = $bindable() }: Props = $props();
  const uid = $props.id();
  /** 창을 열기 전에 한 말은 창 안에 되풀이하지 않는다 */
  let since = $state(Infinity);

  export function show() {
    ref!.returnValue = '';
    since = announcer.latest;
    ref!.showModal();
  }
  export const close = (value?: string) => ref!.close(value);
  export const isOpen = () => !!ref?.open;

  // light-dismiss-a-dialog 지침의 대체 코드: closedby가 없는 브라우저(Safari).
  // 누르기와 떼기가 모두 배경일 때만 닫는다. click에서 닫아야 누름이 뒤의 화면으로 새지 않는다.
  let pressedOutside = false;
  function outside(e: MouseEvent) {
    const r = ref!.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }
  const dismisses = () => closedby === 'any' && !('closedBy' in HTMLDialogElement.prototype);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (키보드는 Esc가 닫는다) -->
<dialog
  bind:this={ref}
  {closedby}
  class={['sheet', wide && 'wide']}
  aria-labelledby="{uid}-title"
  aria-describedby={describedby}
  onclose={() => onclose?.(ref!.returnValue)}
  onpointerdown={(e) => (pressedOutside = e.target === ref && outside(e))}
  onclick={(e) => dismisses() && pressedOutside && e.target === ref && outside(e) && ref!.close()}
>
  <h1 id="{uid}-title" class="mt-0 text-xl">{title}</h1>
  {@render children()}
  <!-- 창이 열려 있으면 창 밖의 알림은 가려지고 읽히지 않는다. 그사이의 말은 여기에 보인다 -->
  <p class="mt-3 mb-0 font-bold empty:sr-only" role="status">{announcer.latest > since ? announcer.text : ''}</p>
</dialog>
