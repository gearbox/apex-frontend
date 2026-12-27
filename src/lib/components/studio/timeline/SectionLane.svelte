<script lang="ts">
  import type { components } from '$lib/api/types';
  import { sectionDisplayName } from '$lib/studio/sections';
  import type { BoundaryRef } from '$lib/studio/timeline/boundaries';
  import type { SectionLaneEditing } from '$lib/studio/timeline/laneEditing';
  import { msToPx, pxToMs } from '$lib/studio/timeline/viewport';
  import * as m from '$paraglide/messages';

  type PlanSection = components['schemas']['PlanSection'];
  type SectionSpan = components['schemas']['SectionSpan'];

  let {
    sections,
    spans,
    durationMs,
    widthPx,
    editing,
  }: {
    sections: PlanSection[];
    spans: readonly SectionSpan[];
    durationMs: number;
    widthPx: number;
    /** Present while the timeline is edited: blocks select, and the selected one can be dragged. */
    editing?: SectionLaneEditing;
  } = $props();

  const HANDLE_PX = 24;
  let lane = $state<HTMLDivElement>();
  /** The pointer that holds a boundary, and how far from it the pointer took hold. */
  let drag: { pointerId: number; ref: BoundaryRef; offsetMs: number } | null = null;
  const selected = $derived(spans.find((span) => span.section_id === editing?.selectedId));

  function msAt(clientX: number): number {
    return pxToMs(clientX - (lane?.getBoundingClientRect().left ?? 0), durationMs, widthPx);
  }

  function grab(event: PointerEvent, ref: BoundaryRef, boundaryMs: number) {
    if (!editing || drag || !event.isPrimary || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, ref, offsetMs: msAt(event.clientX) - boundaryMs };
    editing.ondragstart();
  }
  function move(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    editing?.ondrag(drag.ref, msAt(event.clientX) - drag.offsetMs);
  }
  /** `keep` is false when the drag was taken away: by Escape, a system gesture or a second touch. */
  function release(keep: boolean, event?: PointerEvent) {
    if (!drag || (event && drag.pointerId !== event.pointerId)) return;
    drag = null;
    editing?.ondragend(keep);
  }
  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    release(false);
  }

  $effect(() => {
    // The handles go away with edit mode, even under a held pointer, whose release then never arrives.
    if (!editing) drag = null;
  });

  const colors: Record<PlanSection['kind'], string> = {
    intro: 'border-slate-400/60 bg-slate-400/15',
    verse: 'border-sky-400/60 bg-sky-400/15',
    pre_chorus: 'border-violet-400/60 bg-violet-400/15',
    chorus: 'border-pink-400/60 bg-pink-400/15',
    post_chorus: 'border-rose-400/60 bg-rose-400/15',
    hook: 'border-fuchsia-400/60 bg-fuchsia-400/15',
    bridge: 'border-indigo-400/60 bg-indigo-400/15',
    build: 'border-amber-400/60 bg-amber-400/15',
    drop: 'border-orange-400/60 bg-orange-400/15',
    breakdown: 'border-cyan-400/60 bg-cyan-400/15',
    instrumental: 'border-teal-400/60 bg-teal-400/15',
    interlude: 'border-emerald-400/60 bg-emerald-400/15',
    outro: 'border-slate-500/60 bg-slate-500/15',
  };
</script>

<svelte:window onkeydown={handleKeydown} />

{#snippet block(span: SectionSpan, section: PlanSection)}
  {@const left = msToPx(span.start_ms, durationMs, widthPx)}
  {@const right = msToPx(span.end_ms, durationMs, widthPx)}
  {@const name = sectionDisplayName(section, sections)}
  {@const isSelected = span === selected}
  <svelte:element
    this={editing ? 'button' : 'div'}
    type={editing ? 'button' : undefined}
    role={editing ? 'button' : undefined}
    aria-pressed={editing ? isSelected : undefined}
    class="absolute flex h-9 min-w-0 items-center overflow-hidden rounded-md border px-1 text-[10px] font-semibold text-text {colors[
      section.kind
    ]} {editing ? 'pointer-events-auto' : ''} {isSelected ? 'ring-2 ring-accent' : ''}"
    style="left: {left}px; width: {Math.max(1, right - left)}px"
    title={name}
    onclick={editing
      ? (event: MouseEvent) => {
          // The waveform under the lane seeks on click.
          event.stopPropagation();
          editing.onselect(span.section_id);
        }
      : undefined}
  >
    <span class="truncate">{name}</span>
  </svelte:element>
{/snippet}

<!-- One handle outside each edge of the selected section, so the two never cover each other. They are
     for pointers only: the inspector's fields and buttons are the keyboard path. -->
{#snippet handle(edge: BoundaryRef['edge'], span: SectionSpan)}
  {@const boundaryMs = edge === 'start' ? span.start_ms : span.end_ms}
  {@const boundaryPx = msToPx(boundaryMs, durationMs, widthPx)}
  {@const left =
    edge === 'start'
      ? Math.max(0, boundaryPx - HANDLE_PX)
      : Math.min(widthPx - HANDLE_PX, boundaryPx)}
  <span
    data-boundary-handle={edge}
    aria-hidden="true"
    class="pointer-events-auto absolute top-0 z-20 grid h-9 cursor-ew-resize touch-none place-items-center select-none"
    style="left: {left}px; width: {HANDLE_PX}px"
    onpointerdown={(event) => grab(event, { sectionId: span.section_id, edge }, boundaryMs)}
    onpointermove={move}
    onpointerup={(event) => release(true, event)}
    onpointercancel={(event) => release(false, event)}
    onclick={(event) => event.stopPropagation()}
  >
    <span class="h-9 w-1.5 rounded-full bg-accent"></span>
  </span>
{/snippet}

<div
  bind:this={lane}
  class="pointer-events-none absolute inset-x-0 top-8 h-10"
  role="group"
  aria-label={m.studio_timeline_sections_lane()}
>
  <!-- Keyed by section, not by its times: a moving boundary must not rebuild what holds focus. -->
  {#each spans as span (span.section_id)}
    {@const section = sections.find((item) => item.id === span.section_id)}
    {#if section}{@render block(span, section)}{/if}
  {/each}
  {#if editing && selected}
    {@render handle('start', selected)}
    {@render handle('end', selected)}
  {/if}
</div>
