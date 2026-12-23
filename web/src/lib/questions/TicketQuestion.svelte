<script lang="ts">
  // 자리만 잡아 둔다. #31의 승차권 카드가 같은 props로 이 파일을 대신한다.
  import type { Ticket } from '../survey/ticket';
  let { id }: { id: string; value?: Ticket; onchange: (v: Ticket) => void } = $props();
</script>

<p {id} class="ticket m-0 p-4">승차권 정보 입력은 아직 준비 중입니다.</p>
