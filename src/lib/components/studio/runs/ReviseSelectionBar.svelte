<script lang="ts">
  import * as m from '$paraglide/messages';

  let {
    sectionCount,
    lineCount,
    blocked,
    notice = '',
    oncancel,
    oncontinue,
  }: {
    sectionCount: number;
    lineCount: number;
    blocked: boolean;
    notice?: string;
    oncancel: () => void;
    oncontinue: () => void;
  } = $props();
</script>

<aside
  class="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-2 border-t border-border bg-bg/95 px-4 py-3 shadow-lg backdrop-blur md:static md:mt-5 md:rounded-xl md:border md:shadow-none"
  aria-label={m.studio_revise_selection()}
>
  {#if notice}<p class="text-sm text-warning" role="status">{notice}</p>{/if}
  <div class="flex items-center justify-between gap-3">
    <p class="min-w-0 text-sm font-medium" aria-live="polite">
      {m.studio_revise_selection_count({
        sections: String(sectionCount),
        lines: String(lineCount),
      })}
    </p>
    <div class="flex shrink-0 gap-2">
      <button
        type="button"
        class="rounded-lg border border-border px-3 py-2 text-sm"
        onclick={oncancel}>{m.common_cancel()}</button
      >
      <button
        type="button"
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50"
        disabled={blocked || sectionCount + lineCount === 0}
        title={blocked ? m.studio_run_in_progress() : undefined}
        onclick={oncontinue}>{m.studio_revise_continue()}</button
      >
    </div>
  </div>
</aside>
