<script lang="ts">
  import type { TimelineEditMode } from '$lib/studio/timeline/TimelineEditMode.svelte';
  import type { TimelineContext, TimelineDoc } from '$lib/studio/timeline/document';
  import type { OrderedLyricsSection } from '$lib/studio/timeline/order';
  import SaveBar from '$lib/components/studio/editor/SaveBar.svelte';
  import TapAlongPanel from './TapAlongPanel.svelte';
  import * as m from '$paraglide/messages';

  let {
    mode,
    doc,
    ctx,
    groups,
  }: {
    mode: TimelineEditMode;
    doc: TimelineDoc;
    ctx: TimelineContext | null;
    groups: readonly OrderedLyricsSection[];
  } = $props();

  const group = $derived(groups.find((item) => item.section.id === mode.editor.selectedId));
  const linesTotal = $derived(group ? (ctx?.lineCounts.get(group.section.id) ?? 0) : 0);
  const linesTimed = $derived(
    doc.lines.filter((line) => line.section_id === group?.section.id).length,
  );
</script>

<!-- Both bars are sticky and order themselves: this component must stay a direct child of the page's
     flex column, without a wrapper. -->
{#if mode.tapping && group}
  <TapAlongPanel
    target={mode.tapTarget}
    lines={group.lines}
    {linesTotal}
    linesRemaining={Math.max(0, linesTotal - linesTimed)}
    canUndo={mode.editor.canUndo}
    ontap={() => mode.tap()}
    onundo={() => mode.undoLastTap()}
    onagain={() => mode.playToNextLine()}
    ondone={() => mode.stopTapping()}
  />
{:else}
  <SaveBar
    status={mode.saving ? 'saving' : mode.editor.dirty ? 'unsaved' : 'saved'}
    disabled={mode.saveDisabled}
    closeDisabled={mode.saving}
    error={mode.saveError}
    onclose={() => mode.close()}
    onsave={() => void mode.save()}
  >
    <label class="flex items-center gap-2 text-xs text-text">
      <input type="checkbox" bind:checked={mode.useAsCurrent} />
      {m.studio_timeline_use_current()}
    </label>
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
      disabled={mode.saving}
      onclick={() => mode.requestDiscard()}>{m.studio_editor_discard()}</button
    >
  </SaveBar>
{/if}
