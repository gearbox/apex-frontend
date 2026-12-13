<script lang="ts">
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import * as m from '$paraglide/messages';

  let {
    title,
    isPending = false,
    onconfirm,
    onclose,
  }: {
    title: string;
    isPending?: boolean;
    onconfirm: () => void;
    onclose: () => void;
  } = $props();
</script>

<ConfirmDialog
  title={m.profile_connected_apps_disconnect_title({ title })}
  message={m.profile_connected_apps_disconnect_message({ title })}
  confirmLabel={m.profile_connected_apps_disconnect()}
  cancelLabel={m.common_cancel()}
  tone="danger"
  {isPending}
  {onconfirm}
  oncancel={onclose}
/>
