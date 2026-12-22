<script lang="ts">
  import type { TimelineCoverage as Coverage } from '$lib/studio/timeline/coverage';
  import TimelineCoverage from './TimelineCoverage.svelte';
  import * as m from '$paraglide/messages';

  let {
    coverage,
    complete,
    pending = false,
    disabled = false,
    onmakecurrent,
  }: {
    coverage: Coverage;
    complete: boolean;
    pending?: boolean;
    disabled?: boolean;
    onmakecurrent: () => void;
  } = $props();
</script>

<aside
  class="space-y-3 rounded-xl border border-warning/35 bg-warning/10 p-4"
  aria-label={m.studio_timeline_suno_draft()}
>
  <p class="text-sm text-text">{m.studio_timeline_suno_draft_help()}</p>
  <TimelineCoverage {coverage} {complete} />
  {#if !complete}<p class="text-sm text-warning">
      {m.studio_timeline_incomplete_storyboard()}
    </p>{/if}
  <button
    type="button"
    class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50"
    disabled={pending || disabled}
    aria-busy={pending}
    onclick={onmakecurrent}>{m.studio_timeline_use_current()}</button
  >
</aside>
