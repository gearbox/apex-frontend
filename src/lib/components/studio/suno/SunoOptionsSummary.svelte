<script lang="ts">
  import { sunoOptionRows, type SunoOptions } from '$lib/studio/sunoOptions';

  let {
    options,
    heading,
    compact = false,
  }: { options: SunoOptions; heading?: string; compact?: boolean } = $props();
  let rows = $derived(sunoOptionRows(options));
</script>

{#if rows.length}
  <section class={compact ? 'space-y-1' : 'space-y-2'}>
    {#if heading}<h3 class="font-medium">{heading}</h3>{/if}
    <dl class="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-x-3 gap-y-1 text-sm">
      {#each rows as row (row.key)}
        <dt class="text-text-muted">{row.label}</dt>
        <dd class="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{row.value}</dd>
      {/each}
    </dl>
  </section>
{/if}
