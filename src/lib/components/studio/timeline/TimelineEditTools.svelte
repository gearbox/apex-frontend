<script lang="ts">
  import type { TimelineEditMode } from '$lib/studio/timeline/TimelineEditMode.svelte';
  import type { TimelineContext, TimelineDoc } from '$lib/studio/timeline/document';
  import SectionInspector from './SectionInspector.svelte';
  import TimelineEditToolbar from './TimelineEditToolbar.svelte';
  import * as m from '$paraglide/messages';

  let {
    mode,
    doc,
    ctx,
    playheadMs,
  }: {
    mode: TimelineEditMode;
    doc: TimelineDoc;
    /** `null` while the linked plan or lyrics are loading. */
    ctx: TimelineContext | null;
    playheadMs: number;
  } = $props();

  const editor = $derived(mode.editor);
  const section = $derived(ctx?.sections.find((item) => item.id === editor.selectedId));
</script>

<TimelineEditToolbar
  title={editor.base
    ? m.studio_timeline_editing({ number: String(editor.base.versionNumber) })
    : m.studio_timeline_editing_new()}
  canFill={editor.canFill}
  canUndo={editor.canUndo}
  joined={editor.joined}
  onfill={() => editor.fillGaps()}
  onundo={() => editor.undo()}
  onjoinedchange={(joined) => (editor.joined = joined)}
/>
{#if section && ctx}
  {#key section.id}
    <SectionInspector
      bind:this={mode.inspector}
      {section}
      sections={ctx.sections}
      span={doc.sections.find((span) => span.section_id === section.id)}
      {doc}
      {ctx}
      joined={editor.joined}
      {playheadMs}
      onmove={(edge, milliseconds) =>
        editor.moveBoundary({ sectionId: section.id, edge }, milliseconds)}
      onplayhead={(edge) => mode.moveToPlayhead({ sectionId: section.id, edge })}
      onstart={() => mode.startSectionAtPlayhead(section.id)}
      ontap={() => mode.startTapping()}
      onuntime={() => editor.untimeLines(section.id)}
    />
  {/key}
{/if}
