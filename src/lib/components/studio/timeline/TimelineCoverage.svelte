<script lang="ts">
  import type { TimelineCoverage as Coverage } from '$lib/studio/timeline/coverage';
  import * as m from '$paraglide/messages';
  let { coverage, complete }: { coverage: Coverage; complete: boolean } = $props();
</script>

<div
  class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
  aria-label={m.studio_timeline_coverage()}
>
  <span
    class="rounded-full px-2 py-1 text-xs font-semibold {complete
      ? 'bg-accent/15 text-accent'
      : 'bg-warning/15 text-warning'}"
  >
    {complete ? m.studio_timeline_complete() : m.studio_timeline_partly_timed()}
  </span>
  <span
    >{m.studio_timeline_sections_timed({
      timed: String(coverage.sectionsTimed),
      total: String(coverage.sectionsTotal),
    })}</span
  >
  <span
    >{m.studio_timeline_lines_timed({
      timed: String(coverage.linesTimed),
      total: String(coverage.linesTotal),
    })}</span
  >
  {#if coverage.inferredWords > 0}<span
      >{m.studio_timeline_words_guessed({ count: String(coverage.inferredWords) })}</span
    >{/if}
</div>
