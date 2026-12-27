<script lang="ts">
  import type { TimelineEditMode } from '$lib/studio/timeline/TimelineEditMode.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import LeaveUnsavedSheet from '$lib/components/studio/editor/LeaveUnsavedSheet.svelte';
  import * as m from '$paraglide/messages';

  let { mode }: { mode: TimelineEditMode } = $props();
</script>

{#if mode.confirmDiscard}
  <ConfirmDialog
    title={m.studio_timeline_discard_title()}
    message={m.studio_timeline_discard_body()}
    confirmLabel={m.studio_editor_discard()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    onconfirm={() => mode.discard()}
    oncancel={() => (mode.confirmDiscard = false)}
  />
{/if}
{#if mode.baseMissing}
  <ConfirmDialog
    title={m.studio_timeline_base_missing_title()}
    message={m.studio_timeline_base_missing_body()}
    confirmLabel={m.studio_save()}
    cancelLabel={m.common_cancel()}
    onconfirm={() => mode.saveSeparately()}
    oncancel={() => (mode.baseMissing = false)}
  />
{/if}
{#if mode.confirmClose}
  <LeaveUnsavedSheet
    onstay={() => (mode.confirmClose = false)}
    onleave={() => mode.closeAnyway()}
  />
{/if}
{#if mode.autosave.pendingLeave}
  <LeaveUnsavedSheet onstay={() => mode.autosave.stay()} onleave={() => mode.autosave.leave()} />
{/if}
