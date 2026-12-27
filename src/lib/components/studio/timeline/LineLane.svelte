<script lang="ts">
  import type { LineSpan } from '$lib/studio/timeline/document';
  import { msToPx } from '$lib/studio/timeline/viewport';

  let {
    spans,
    durationMs,
    widthPx,
  }: { spans: readonly LineSpan[]; durationMs: number; widthPx: number } = $props();
</script>

<div class="pointer-events-none absolute inset-x-0 top-[5.25rem] h-5" aria-hidden="true">
  {#each spans as span (`${span.section_id}:${span.line_index}`)}
    {@const left = msToPx(span.start_ms, durationMs, widthPx)}
    <span class="absolute top-0 h-4 w-px bg-accent" style="left: {left}px"></span>
  {/each}
</div>
