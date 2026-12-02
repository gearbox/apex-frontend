<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import {
    disconnectSunoMutationOptions,
    startSunoConnect,
    sunoConnectionQueryOptions,
    sunoState,
  } from '$lib/queries/sunoLink';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import { isAppDirty } from '$lib/services/appDirty';
  import { appDisplayName } from '$lib/stores/product';
  import { formatDate } from '$lib/utils/format';
  import * as m from '$paraglide/messages';
  const qc = useQueryClient();
  const connection = createQuery(sunoConnectionQueryOptions);
  const disconnect = createMutation(() => disconnectSunoMutationOptions(qc));
  let connectionState = $derived(sunoState(connection));
  let leave = $state(false);
  let confirming = $state(false);
  let disconnecting = $state(false);
  let connecting = $state(false);
  let error = $state('');
  async function connect() {
    leave = false;
    connecting = true;
    error = '';
    try {
      await startSunoConnect('/app/studio/integrations');
    } catch (cause) {
      error = sunoErrorMessage(cause);
    } finally {
      connecting = false;
    }
  }
  async function remove() {
    if (disconnecting) return;
    disconnecting = true;
    error = '';
    try {
      await disconnect.mutateAsync();
      confirming = false;
    } catch (cause) {
      error = sunoErrorMessage(cause);
    } finally {
      disconnecting = false;
    }
  }
</script>

<svelte:head><title>{m.studio_integrations_title()}</title></svelte:head>
<section data-testid="connected-services" class="mx-auto max-w-3xl space-y-6 p-6">
  <h1 class="font-display text-3xl font-semibold">{m.studio_integrations_title()}</h1>
  {#if connectionState === 'loading'}<p role="status">{m.common_loading()}</p>
  {:else if connectionState === 'off'}<p>{m.studio_integrations_off()}</p>
  {:else if connectionState === 'error'}<p role="alert">{m.suno_songs_error()}</p>
    <button class="underline" onclick={() => void connection.refetch()}>{m.common_retry()}</button>
  {:else}
    <article class="space-y-4 rounded-2xl border border-border bg-surface p-5">
      <h2 class="text-xl font-semibold">{m.suno_title()}</h2>
      <p>
        {connectionState === 'active' && connection.data?.connected_at
          ? m.suno_status_connected({ date: formatDate(connection.data.connected_at) })
          : connectionState === 'reauth'
            ? m.suno_status_reauth()
            : m.suno_status_not_connected()}
      </p>
      {#if connection.isRefetchError}<p role="status">
          {m.studio_refresh_error()}
          <button class="underline" onclick={() => void connection.refetch()}
            >{m.common_retry()}</button
          >
        </p>{/if}
      {#if error && !confirming}<p role="alert" class="text-danger">{error}</p>{/if}
      {#if connectionState === 'active' || connectionState === 'reauth'}<button
          type="button"
          class="rounded-lg border border-border px-4 py-2"
          onclick={() => (confirming = true)}>{m.suno_disconnect()}</button
        >{/if}
      {#if connectionState !== 'active'}<button
          type="button"
          class="rounded-lg bg-accent px-4 py-2 text-bg disabled:opacity-50"
          disabled={connecting}
          onclick={() => (isAppDirty() ? (leave = true) : void connect())}
          >{connecting
            ? m.suno_connecting()
            : connectionState === 'reauth'
              ? m.suno_reconnect()
              : m.suno_connect()}</button
        >{/if}
    </article>
    <aside class="space-y-2 text-sm text-text-muted">
      <p>{m.suno_privacy_stored()}</p>
      <p>{m.suno_privacy_sent()}</p>
      <p>{m.suno_registered_as({ product: $appDisplayName })}</p>
    </aside>
  {/if}
</section>
{#if confirming}<ConfirmDialog
    title={m.suno_disconnect_title()}
    message={m.suno_disconnect_message({ product: $appDisplayName })}
    confirmLabel={m.suno_disconnect()}
    tone="danger"
    isPending={disconnecting}
    {error}
    oncancel={() => (confirming = false)}
    onconfirm={() => void remove()}
  />{/if}
{#if leave}<ConfirmDialog
    title={m.suno_leave_title()}
    message={m.suno_leave_unsaved()}
    confirmLabel={m.suno_leave_confirm()}
    isPending={connecting}
    oncancel={() => (leave = false)}
    onconfirm={() => void connect()}
  />{/if}
