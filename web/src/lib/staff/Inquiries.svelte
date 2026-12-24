<script lang="ts">
  import Inquiries from '../talk/Inquiries.svelte';
  let { id }: { id?: string } = $props();
</script>

<Inquiries {id} staff />
