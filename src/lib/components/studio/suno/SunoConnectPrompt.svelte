<script lang="ts">
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import { startSunoConnect } from '$lib/queries/sunoLink';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import { appDisplayName } from '$lib/stores/product';
  import * as m from '$paraglide/messages';

  let {
    connectionState,
    returnTo,
    connectBlocked,
    connectWarning = () => m.suno_leave_unsaved(),
  }: {
    connectionState: 'not_connected' | 'reauth';
    returnTo: string;
    connectBlocked: () => boolean;
    connectWarning?: () => string;
  } = $props();

  let connectError = $state('');
  let connecting = $state(false);
  let confirmLeave = $state(false);

  async function connect() {
    confirmLeave = false;
    connecting = true;
    connectError = '';
    try {
      await startSunoConnect(returnTo);
    } catch (error) {
      connectError = sunoErrorMessage(error);
    } finally {
      connecting = false;
    }
  }
</script>

<div class="space-y-4">
  <p class="text-sm text-text-muted">
    {connectionState === 'reauth'
      ? m.suno_status_reauth()
      : m.suno_explain({ product: $appDisplayName })}
  </p>
  <button
    type="button"
    class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
    disabled={connecting}
    onclick={() => (connectBlocked() ? (confirmLeave = true) : void connect())}
    >{connecting
      ? m.suno_connecting()
      : connectionState === 'reauth'
        ? m.suno_reconnect()
        : m.suno_connect()}</button
  >
  {#if connectError}<p role="alert" class="text-danger">{connectError}</p>{/if}
</div>
{#if confirmLeave}<ConfirmDialog
    title={m.suno_leave_title()}
    message={connectWarning()}
    confirmLabel={m.suno_leave_confirm()}
    oncancel={() => (confirmLeave = false)}
    onconfirm={() => void connect()}
  />{/if}
