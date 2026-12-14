<script lang="ts">
  import { page } from '$app/stores';
  import { appDisplayName } from '$lib/stores/product';
  import { parseConsentQuery } from '$lib/integrations/mcpConnect';
  import ConsentRequestCard from '$lib/components/connect/ConsentRequestCard.svelte';
  import * as m from '$paraglide/messages';

  let consentQuery = $derived(parseConsentQuery($page.url));
</script>

<svelte:head>
  <title>{m.mcp_connect_page_title({ product: $appDisplayName })}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="flex w-full justify-center">
  {#if consentQuery.kind === 'request'}
    {#key consentQuery.id}
      <ConsentRequestCard requestId={consentQuery.id} />
    {/key}
  {:else if consentQuery.kind === 'error'}
    <section class="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
      <h1 class="text-xl font-semibold text-text">{m.mcp_connect_start_error()}</h1>
    </section>
  {:else}
    <section class="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
      <h1 class="text-xl font-semibold text-text">{m.mcp_connect_missing()}</h1>
    </section>
  {/if}
</div>
