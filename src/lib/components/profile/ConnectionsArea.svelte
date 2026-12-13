<script lang="ts">
  import { onMount } from 'svelte';
  import { createQuery } from '@tanstack/svelte-query';
  import { probeStudio, studioCapability } from '$lib/product/capabilities';
  import { mcpConnectionsQueryOptions } from '$lib/queries/mcpConnect';
  import ConnectedServicesSummary from './ConnectedServicesSummary.svelte';
  import ConnectedAppsSection from './ConnectedAppsSection.svelte';
  import * as m from '$paraglide/messages';

  const appsQuery = createQuery(() => mcpConnectionsQueryOptions());
  onMount(() => {
    void probeStudio();
  });
  let showApps = $derived(appsQuery.data !== null);
  let showServices = $derived($studioCapability === 'available');
</script>

{#if showApps || showServices}
  <section class="appearance-section" data-testid="connections-area">
    <p class="section-header">{m.profile_connected_apps_connections()}</p>
    {#if showServices}<ConnectedServicesSummary />{/if}
    {#if showApps}<ConnectedAppsSection />{/if}
  </section>
{/if}
