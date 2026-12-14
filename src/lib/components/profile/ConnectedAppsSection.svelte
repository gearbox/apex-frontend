<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { addToast } from '$lib/stores/toasts';
  import { clientIdentity, redirectTarget, mcpServerUrl } from '$lib/integrations/mcpConnect';
  import {
    mcpConnectionsQueryOptions,
    mcpDisconnectMutationOptions,
    type McpConnection,
  } from '$lib/queries/mcpConnect';
  import { formatDate, formatRelativeDate } from '$lib/utils/format';
  import DisconnectAppDialog from './DisconnectAppDialog.svelte';
  import * as m from '$paraglide/messages';

  const queryClient = useQueryClient();
  const connectionsQuery = createQuery(() => mcpConnectionsQueryOptions());
  const disconnectMutation = createMutation(() => mcpDisconnectMutationOptions(queryClient));
  const serverUrl = mcpServerUrl();
  let selected = $state<McpConnection | null>(null);
  let copiedMessage = $state('');
  let serverInput = $state<HTMLInputElement>();

  function translatedTarget(connection: McpConnection) {
    return redirectTarget(connection.client.redirect, {
      web: (host) => m.mcp_connect_redirect_web({ host }),
      loopback: () => m.mcp_connect_redirect_loopback(),
      app: (scheme) => m.mcp_connect_redirect_app({ scheme }),
    });
  }

  function identity(connection: McpConnection) {
    return clientIdentity(connection.client, m.mcp_connect_unnamed_app());
  }

  async function copyServerUrl(): Promise<void> {
    copiedMessage = '';
    try {
      await navigator.clipboard.writeText(serverUrl);
      copiedMessage = m.profile_connected_apps_copied();
    } catch {
      serverInput?.focus();
      serverInput?.select();
      copiedMessage = m.profile_connected_apps_copy_manual();
    }
  }

  async function disconnect(): Promise<void> {
    if (!selected) return;
    const connection = selected;
    try {
      await disconnectMutation.mutateAsync(connection.grant_id);
      addToast({ type: 'success', message: m.profile_connected_apps_disconnected_generic() });
    } catch {
      addToast({ type: 'error', message: m.profile_connected_apps_disconnect_error() });
    } finally {
      selected = null;
    }
  }
</script>

{#if connectionsQuery.data !== null}
  <div class="space-y-3" aria-busy={connectionsQuery.isPending}>
    <p class="text-sm font-semibold text-text">{m.profile_connected_apps_apps_group()}</p>
    {#if connectionsQuery.isPending}
      <div class="animate-pulse space-y-2" aria-hidden="true">
        <div class="h-12 rounded-lg bg-surface-hover"></div>
        <div class="h-12 rounded-lg bg-surface-hover"></div>
      </div>
    {:else if connectionsQuery.data && connectionsQuery.data.length > 0}
      <ul class="divide-y divide-border rounded-xl border border-border">
        {#each connectionsQuery.data as connection (connection.grant_id)}
          {@const appIdentity = identity(connection)}
          {@const target = translatedTarget(connection)}
          <li class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="min-w-0 flex-1">
              <div class="flex min-w-0 items-center gap-2">
                <span class="truncate font-medium text-text" title={appIdentity.title}
                  >{appIdentity.title}</span
                >
                {#if appIdentity.verified}
                  <span class="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-xs text-success"
                    >{m.mcp_connect_verified()}</span
                  >
                {:else}
                  <span class="shrink-0 rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning"
                    >{m.mcp_connect_unverified()}</span
                  >
                {/if}
              </div>
              <p class="mt-1 text-sm text-text-muted">{target.label}</p>
              <p class="mt-1 text-xs text-text-dim">
                {m.profile_connected_apps_connected_at({
                  date: formatDate(connection.connected_at),
                })}
                <span aria-hidden="true"> · </span>
                {m.profile_connected_apps_last_used({
                  relative: formatRelativeDate(connection.last_used_at),
                })}
              </p>
            </div>
            <button
              type="button"
              class="self-start rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-surface-hover sm:self-auto"
              onclick={() => (selected = connection)}
            >
              {m.profile_connected_apps_disconnect()}
            </button>
          </li>
        {/each}
      </ul>
      <p class="text-xs text-text-muted">{m.profile_connected_apps_logout_warning()}</p>
    {:else if connectionsQuery.data?.length === 0}
      <div class="space-y-3 rounded-xl border border-border p-4">
        <p class="text-sm text-text-muted">{m.profile_connected_apps_empty()}</p>
        <div class="flex flex-col gap-2 sm:flex-row">
          <input
            bind:this={serverInput}
            class="min-w-0 flex-1 rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text"
            readonly
            value={serverUrl}
            aria-label={m.profile_connected_apps_server_url()}
          />
          <button
            type="button"
            class="rounded-lg border border-border px-3 py-2 text-sm font-semibold"
            onclick={copyServerUrl}>{m.profile_connected_apps_copy()}</button
          >
        </div>
        <p class="text-xs text-text-muted">{m.profile_connected_apps_hint()}</p>
        <p class="text-xs text-text-muted">{m.profile_connected_apps_logout_warning()}</p>
        <span class="sr-only" aria-live="polite">{copiedMessage}</span>
      </div>
    {/if}

    {#if connectionsQuery.isError}
      <div
        class="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        role="alert"
      >
        <span>{m.profile_connected_apps_load_error()}</span>
        <button
          type="button"
          class="ml-2 font-semibold underline"
          onclick={() => connectionsQuery.refetch()}>{m.mcp_connect_try_again()}</button
        >
      </div>
    {/if}
  </div>
{/if}

{#if selected}
  <DisconnectAppDialog
    title={identity(selected).title}
    isPending={disconnectMutation.isPending}
    onconfirm={disconnect}
    onclose={() => (selected = null)}
  />
{/if}
