<script lang="ts">
  import { tick } from 'svelte';
  import type { LineSpan, SectionSpan } from '$lib/studio/timeline/document';
  import type { OrderedLyricsSection } from '$lib/studio/timeline/order';
  import { lineKey } from '$lib/studio/timeline/order';
  import { formatTimelineMs } from '$lib/studio/timeline/time';
  import { sectionDisplayName } from '$lib/studio/sections';
  import * as m from '$paraglide/messages';

  let {
    groups,
    sectionSpans,
    lineSpans,
    currentMs,
    follow,
    selectedSectionId = null,
    onselectsection,
    nextLineKey = null,
    onseek,
  }: {
    groups: OrderedLyricsSection[];
    sectionSpans: readonly SectionSpan[];
    lineSpans: readonly LineSpan[];
    currentMs: number;
    follow: boolean;
    selectedSectionId?: string | null;
    onselectsection?: (sectionId: string) => void;
    nextLineKey?: string | null;
    onseek: (milliseconds: number) => void;
  } = $props();

  const sectionSpanMap = $derived(new Map(sectionSpans.map((span) => [span.section_id, span])));
  const lineSpanMap = $derived(
    new Map(lineSpans.map((span) => [lineKey(span.section_id, span.line_index), span])),
  );
  const activeSpan = $derived(
    lineSpans.find((span) => span.start_ms <= currentMs && currentMs < span.end_ms) ?? null,
  );
  const activeLineKey = $derived(
    activeSpan ? lineKey(activeSpan.section_id, activeSpan.line_index) : null,
  );

  $effect(() => {
    const next = nextLineKey;
    if (next) {
      void tick().then(() => {
        document.getElementById(`timeline-line-${next}`)?.scrollIntoView?.({
          behavior: 'smooth',
          block: 'center',
        });
      });
      return;
    }
    const active = activeLineKey;
    if (!active || !follow) return;
    void tick().then(() => {
      document.getElementById(`timeline-line-${active}`)?.scrollIntoView?.({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
  });
</script>

<section class="mt-5" aria-labelledby="timeline-lyrics-heading">
  <h2 id="timeline-lyrics-heading" class="mb-3 text-base font-semibold text-text">
    {m.studio_timeline_lyrics()}
  </h2>
  <div class="space-y-4">
    {#each groups as group (group.section.id)}
      {@const sectionSpan = sectionSpanMap.get(group.section.id)}
      <section
        class="rounded-xl border border-border bg-surface/50 p-3"
        aria-label={sectionDisplayName(
          group.section,
          groups.map((item) => item.section),
        )}
      >
        <h3 class="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
          <span
            >{sectionDisplayName(
              group.section,
              groups.map((item) => item.section),
            )}</span
          >
          {#if !sectionSpan}<span class="text-xs font-normal text-text-muted"
              >{m.studio_timeline_not_timed()}</span
            >{/if}
          {#if onselectsection}<button
              type="button"
              class="ml-auto rounded-lg border border-border px-2 py-1 text-xs font-medium"
              aria-pressed={selectedSectionId === group.section.id}
              onclick={() => onselectsection?.(group.section.id)}
              >{m.studio_timeline_edit_section({
                section: sectionDisplayName(
                  group.section,
                  groups.map((item) => item.section),
                ),
              })}</button
            >{/if}
        </h3>
        {#if group.lines.length > 0}
          <ol class="space-y-1">
            {#each group.lines as line (`${line.sectionId}:${line.lineIndex}`)}
              {@const key = lineKey(line.sectionId, line.lineIndex)}
              {@const span = lineSpanMap.get(key)}
              {@const active = activeLineKey === key}
              {@const next = nextLineKey === key}
              <li
                id={`timeline-line-${key}`}
                class="rounded-lg {next
                  ? 'bg-warning/20 ring-1 ring-warning/50'
                  : active
                    ? 'bg-accent/15'
                    : ''}"
              >
                {#if span}
                  <button
                    type="button"
                    class="flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left text-sm text-text hover:bg-surface-hover"
                    aria-current={next ? 'step' : active ? 'time' : undefined}
                    onclick={() => onseek(span.start_ms)}
                  >
                    <span class="w-16 shrink-0 font-mono text-xs tabular-nums text-accent"
                      >{formatTimelineMs(span.start_ms)}</span
                    >
                    <span>{line.text}</span>
                  </button>
                {:else}
                  <div class="flex gap-3 px-2 py-2 text-sm text-text-muted">
                    <span class="w-16 shrink-0 font-mono text-xs"
                      >{m.studio_timeline_not_timed()}</span
                    >
                    <span>{line.text}</span>
                  </div>
                {/if}
              </li>
            {/each}
          </ol>
        {:else if group.section.instrumental || group.section.kind === 'instrumental'}
          <p class="px-2 py-1 text-sm text-text-muted">{m.studio_section_kind_instrumental()}</p>
        {:else if !sectionSpan}
          <p class="px-2 py-1 text-sm text-text-muted">{m.studio_timeline_not_timed()}</p>
        {/if}
      </section>
    {/each}
  </div>
</section>
