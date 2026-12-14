<script lang="ts">
  import { mcpServerUrl } from '$lib/integrations/mcpConnect';
  import CopyButton from '$lib/components/ui/CopyButton.svelte';
  import * as m from '$paraglide/messages';

  interface Props {
    heading: string;
  }

  let { heading }: Props = $props();
  const serverUrl = mcpServerUrl();
  let serverInput = $state<HTMLInputElement>();

  function selectServerUrl(): void {
    serverInput?.focus();
    serverInput?.select();
  }
</script>

<div class="space-y-3 rounded-xl border border-border p-4">
  <p class="text-sm font-semibold text-text">{heading}</p>
  <div class="flex flex-col gap-2 sm:flex-row">
    <input
      bind:this={serverInput}
      class="min-w-0 flex-1 rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text"
      readonly
      value={serverUrl}
      aria-label={m.profile_connected_apps_server_url()}
    />
    <CopyButton
      text={serverUrl}
      label={m.profile_connected_apps_copy()}
      copiedLabel={m.profile_connected_apps_copied()}
      failedLabel={m.profile_connected_apps_copy_manual()}
      onFailure={selectServerUrl}
    />
  </div>
  <p class="text-xs text-text-muted">{m.profile_connected_apps_hint()}</p>
</div>
