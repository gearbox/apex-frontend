<script lang="ts">
  import type { components } from '$lib/api/types';
  import { sectionDisplayName } from '$lib/studio/sections';
  import { msToPx } from '$lib/studio/timeline/viewport';
  import * as m from '$paraglide/messages';

  type PlanSection = components['schemas']['PlanSection'];
  type SectionSpan = components['schemas']['SectionSpan'];

  let {
    sections,
    spans,
    durationMs,
    widthPx,
  }: { sections: PlanSection[]; spans: SectionSpan[]; durationMs: number; widthPx: number } =
    $props();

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

<div
  class="pointer-events-none absolute inset-x-0 top-8 h-10"
  aria-label={m.studio_timeline_sections_lane()}
>
  {#each spans as span (`${span.section_id}:${span.start_ms}`)}
    {@const section = sections.find((item) => item.id === span.section_id)}
    {#if section}
      {@const left = msToPx(span.start_ms, durationMs, widthPx)}
      {@const right = msToPx(span.end_ms, durationMs, widthPx)}
      <div
        class="absolute flex h-9 min-w-0 items-center overflow-hidden rounded-md border px-1 text-[10px] font-semibold text-text {colors[
          section.kind
        ]}"
        style="left: {left}px; width: {Math.max(1, right - left)}px"
        title={sectionDisplayName(section, sections)}
      >
        <span class="truncate">{sectionDisplayName(section, sections)}</span>
      </div>
    {/if}
  {/each}
</div>
