<script lang="ts">
  // 확인창: 취소가 먼저이고 초점을 받는다(dialog 지침). 입력칸이 있으면(fields) 첫 입력칸이 초점을 받는다.
  import type { Snippet } from 'svelte';
  import { Button } from '../button';
  import type { ButtonVariant } from '../button/button.svelte';
  import Dialog from './dialog.svelte';

  type Props = {
    title: string;
    confirmLabel: string;
    cancelLabel?: string;
    /** 확인 버튼의 모양 */
    variant?: ButtonVariant;
    /** 평가자 화면: 큰 버튼을 세로로 */
    stacked?: boolean;
    /** 본문에 입력칸이 있다 */
    fields?: boolean;
    bodyClass?: string;
    onconfirm: () => void;
    /** 확인하지 않고 닫았다 */
    oncancel?: () => void;
    /** 닫힌 뒤에 항상(확인이면 onconfirm 다음) */
    onclose?: () => void;
    children?: Snippet;
  };
  let { title, confirmLabel, cancelLabel = '취소', variant = 'default', stacked, fields, bodyClass, onconfirm, oncancel, onclose, children }: Props = $props();
  const uid = $props.id();
  let dialog: Dialog;

  /** 누른 버튼의 값. 닫힘 알림은 늦게 와서, 그사이의 연타가 returnValue를 비울 수 있다 */
  let submitted: string | undefined;
  // 누른 것을 처리하기 전에는 다시 열지 않는다(확인 버튼에서 Enter를 빠르게 두 번)
  export const show = () => {
    if (submitted === undefined) dialog.show();
  };

  // 창이 닫혀 초점이 돌아온 뒤에 일한다. 일한 뒤에 옮긴 초점이 남는다.
  function closed(returned: string) {
    const value = submitted ?? returned;
    submitted = undefined;
    if (value === 'ok') onconfirm();
    else oncancel?.();
    onclose?.();
  }
  const size = $derived(stacked ? 'lg' : 'default');
</script>

<Dialog bind:this={dialog} {title} wide={!stacked} describedby={fields ? undefined : `${uid}-body`} onclose={closed}>
  <form method="dialog" onsubmit={(e) => (submitted = (e.submitter as HTMLButtonElement | null)?.value)}>
    <div id="{uid}-body" class={bodyClass}>{@render children?.()}</div>
    <div class={stacked ? 'mt-4 flex flex-col gap-3' : 'actions'}>
      <!-- 큰 버튼을 쌓은 위험한 일은 눈에 띄는 색도 취소에 둔다 -->
      <Button type="submit" value="cancel" {size} variant={stacked && variant !== 'default' ? 'default' : 'outline'} autofocus={!fields} formnovalidate>{cancelLabel}</Button>
      <Button type="submit" value="ok" {size} {variant}>{confirmLabel}</Button>
    </div>
  </form>
</Dialog>
