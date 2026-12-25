<script lang="ts">
  // required-field-feedback: 필수가 기본이고 '(선택)'만 보인다. named는 입력칸의 required로 알 수 없는 문항에 '(필수)'를 읽어 준다.
  let { required = false, named = false }: { required?: boolean; named?: boolean } = $props();
</script>

{#if !required}<span class="ms-1 text-sm font-normal text-muted-foreground">(선택)</span>{:else if named}<span class="visually-hidden"> (필수)</span>{/if}
