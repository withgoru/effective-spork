<script>
  // forms 지침: 화면이 바뀌면 새 화면의 제목으로 초점 이동
  let { children } = $props();
  let el;
  let first = !history.state?.moved;
  $effect(() => { if (!first) el.focus(); });
</script>
<h1 bind:this={el} tabindex="-1">{@render children()}</h1>
