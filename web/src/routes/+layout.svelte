<script lang="ts">
  import '../app.css';
  import { SERVICE_NAME } from '../lib/name';
  let { children } = $props();
  // 서버가 없는 빌드에는 로그인이 아예 들어가지 않는다
  const gate = __SYNC__ ? import('../lib/account/Gate.svelte') : undefined;
</script>
<svelte:head><meta name="apple-mobile-web-app-title" content={__SYNC__ ? SERVICE_NAME : '열차점검 시험'} /></svelte:head>
{#if __SYNC__}
  {#await gate then module}
    {#if module}<module.default {children} />{/if}
  {/await}
{:else}
  {@render children()}
{/if}
