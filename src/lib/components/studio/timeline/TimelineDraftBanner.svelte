<script lang="ts">
  import type { StoredTimelineDraft } from '$lib/studio/timeline/timelineDraftStore';
  import { formatRelativeDate } from '$lib/utils/format';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import * as m from '$paraglide/messages';

  let {
    draft,
    resuming,
    usable,
    unusableMessage,
    onresume,
    ondiscard,
  }: {
    draft: StoredTimelineDraft;
    /** Resume was pressed and is still loading. Discard stays possible and cancels it. */
    resuming: boolean;
    usable: boolean;
    unusableMessage: string;
    onresume: () => void;
    ondiscard: () => void;
  } = $props();

  let confirmDiscard = $state(false);
</script>

<aside class="space-y-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
  <p class="text-sm font-semibold text-text">
    {m.studio_timeline_draft_banner({ time: formatRelativeDate(draft.savedAt) })}
  </p>
  {#if !usable}<p class="text-sm text-warning">{unusableMessage}</p>{/if}
  <div class="flex flex-wrap gap-2">
    {#if usable}<button
        type="button"
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50"
        aria-busy={resuming}
        disabled={resuming}
        onclick={onresume}>{m.studio_timeline_draft_resume()}</button
      >{/if}
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-sm"
      onclick={() => (confirmDiscard = true)}>{m.studio_editor_discard()}</button
    >
  </div>
</aside>

{#if confirmDiscard}
  <ConfirmDialog
    title={m.studio_timeline_discard_title()}
    message={m.studio_timeline_discard_body()}
    confirmLabel={m.studio_editor_discard()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    onconfirm={() => {
      confirmDiscard = false;
      ondiscard();
    }}
    oncancel={() => (confirmDiscard = false)}
  />
{/if}
