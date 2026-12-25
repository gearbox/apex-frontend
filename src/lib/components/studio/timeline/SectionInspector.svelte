<script lang="ts">
  import type { PlanSection } from '$lib/studio/timeline/order';
  import type { SectionSpan, TimelineContext, TimelineDoc } from '$lib/studio/timeline/document';
  import { boundaryLimits, sectionStartWindow } from '$lib/studio/timeline/boundaries';
  import { nextTapTarget } from '$lib/studio/timeline/tapAlong';
  import { formatTimelineMsExact } from '$lib/studio/timeline/time';
  import { sectionDisplayName } from '$lib/studio/sections';
  import BoundaryField from './BoundaryField.svelte';
  import * as m from '$paraglide/messages';

  let {
    section,
    sections,
    span,
    doc,
    ctx,
    joined,
    positionMs,
    onmove,
    onstart,
    ontap,
    onuntime,
    oninvalidchange,
  }: {
    section: PlanSection;
    sections: PlanSection[];
    span: SectionSpan | undefined;
    doc: TimelineDoc;
    ctx: TimelineContext;
    joined: boolean;
    positionMs: number;
    onmove: (edge: 'start' | 'end', milliseconds: number) => void;
    onstart: () => void;
    ontap: () => void;
    onuntime: () => void;
    oninvalidchange: (invalid: boolean) => void;
  } = $props();

  const heading = $derived(sectionDisplayName(section, sections));
  const startLimits = $derived(
    span ? boundaryLimits(doc, ctx, { sectionId: section.id, edge: 'start' }, joined) : null,
  );
  const endLimits = $derived(
    span ? boundaryLimits(doc, ctx, { sectionId: section.id, edge: 'end' }, joined) : null,
  );
  const startWindow = $derived(!span ? sectionStartWindow(doc, ctx, section.id) : null);
  const sectionLines = $derived(doc.lines.filter((line) => line.section_id === section.id));
  const totalLines = $derived(ctx.lineCounts.get(section.id) ?? 0);
  const untimedLines = $derived(totalLines - sectionLines.length);
  const canTap = $derived(
    Boolean(span && untimedLines > 0 && nextTapTarget(doc, ctx, section.id, span.start_ms, [])),
  );
  let startInvalid = $state(false);
  let endInvalid = $state(false);
  let startField = $state<{ commit: () => boolean }>();
  let endField = $state<{ commit: () => boolean }>();

  export function commitTypedTime(): boolean {
    if (!span) return true;
    return (startField?.commit() ?? true) && (endField?.commit() ?? true);
  }

  function updateInvalid(edge: 'start' | 'end', invalid: boolean) {
    if (edge === 'start') startInvalid = invalid;
    else endInvalid = invalid;
    oninvalidchange(startInvalid || endInvalid);
  }
</script>

<section
  class="space-y-3 rounded-xl border border-border bg-surface p-4"
  aria-labelledby="section-inspector-heading"
>
  <h2
    id="section-inspector-heading"
    tabindex="-1"
    class="font-display text-lg font-semibold text-text"
  >
    {heading}
  </h2>
  {#if span && startLimits && endLimits}
    <BoundaryField
      bind:this={startField}
      edge="start"
      valueMs={span.start_ms}
      minMs={startLimits.minMs}
      maxMs={startLimits.maxMs}
      minStop={startLimits.minStop}
      maxStop={startLimits.maxStop}
      {positionMs}
      oncommit={(milliseconds) => onmove('start', milliseconds)}
      oninvalidchange={(invalid) => updateInvalid('start', invalid)}
    />
    <BoundaryField
      bind:this={endField}
      edge="end"
      valueMs={span.end_ms}
      minMs={endLimits.minMs}
      maxMs={endLimits.maxMs}
      minStop={endLimits.minStop}
      maxStop={endLimits.maxStop}
      {positionMs}
      oncommit={(milliseconds) => onmove('end', milliseconds)}
      oninvalidchange={(invalid) => updateInvalid('end', invalid)}
    />
  {:else}
    <div class="flex flex-wrap items-center gap-3">
      <button
        type="button"
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50"
        disabled={!startWindow || positionMs < startWindow.minMs || positionMs > startWindow.maxMs}
        onclick={onstart}>{m.studio_timeline_start_here()}</button
      >
      {#if !startWindow}<p class="text-xs text-warning">{m.studio_timeline_start_here_no_room()}</p>
      {:else}<p class="text-xs text-text-muted">
          {m.studio_timeline_start_here_range({
            min: formatTimelineMsExact(startWindow.minMs),
            max: formatTimelineMsExact(startWindow.maxMs),
          })}
        </p>{/if}
    </div>
  {/if}
  <div class="flex flex-wrap items-center gap-3 border-t border-border pt-3">
    <p class="text-sm text-text-muted">
      {m.studio_timeline_lines_timed({
        timed: String(sectionLines.length),
        total: String(totalLines),
      })}
    </p>
    {#if span}
      <button
        type="button"
        class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
        disabled={!canTap}
        aria-describedby={!canTap && untimedLines > 0 ? 'timeline-tap-no-room' : undefined}
        onclick={ontap}>{m.studio_timeline_tap()}</button
      >
      {#if !canTap && untimedLines > 0}<p
          id="timeline-tap-no-room"
          class="basis-full text-xs text-text-muted"
        >
          {m.studio_timeline_tap_no_room()}
        </p>{/if}
      {#if sectionLines.length > 0}<button
          type="button"
          class="rounded-lg border border-border px-3 py-2 text-sm"
          onclick={onuntime}>{m.studio_timeline_untime_lines()}</button
        >{/if}
    {/if}
  </div>
</section>
