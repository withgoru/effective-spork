<script>
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import { Label } from '$lib/components/ui/label';
  import { app, saved } from '$lib/store.svelte.js';
  import Icon from './Icon.svelte';
  let { field } = $props();
  const error = $derived(app.tried && !app.fields[field.id]?.trim() ? field.error : '');
  const describedby = $derived([`${field.id}-hint`, error && `${field.id}-error`].filter(Boolean).join(' '));
</script>

<div class="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
  <Label for={field.id} class="text-base font-bold">{field.label} (필수)</Label>
  <p id="{field.id}-hint" class="m-0 text-muted-foreground">{field.hint}</p>
  {#if error}<p id="{field.id}-error" class="m-0 flex gap-2 font-bold text-destructive"><Icon name="warning-triangle" />{error}</p>{/if}
  {#if field.long}
    <Textarea id={field.id} name={field.id} rows={3} required bind:value={app.fields[field.id]} oninput={saved} aria-describedby={describedby} aria-invalid={error ? 'true' : undefined} />
  {:else}
    <Input id={field.id} name={field.id} required autocomplete="off" bind:value={app.fields[field.id]} oninput={saved} aria-describedby={describedby} aria-invalid={error ? 'true' : undefined} />
  {/if}
</div>
