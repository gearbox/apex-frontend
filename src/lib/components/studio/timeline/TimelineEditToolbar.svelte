<script lang="ts">
  import * as m from '$paraglide/messages';

  let {
    title,
    canFill,
    canUndo,
    joined,
    onfill,
    onundo,
    onjoinedchange,
  }: {
    title: string;
    canFill: boolean;
    canUndo: boolean;
    joined: boolean;
    onfill: () => void;
    onundo: () => void;
    onjoinedchange: (joined: boolean) => void;
  } = $props();
</script>

<div class="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
  <h2 class="mr-auto text-sm font-semibold text-text">{title}</h2>
  <button
    type="button"
    class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
    disabled={!canFill}
    onclick={onfill}>{m.studio_timeline_fill_gaps()}</button
  >
  <button
    type="button"
    class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
    disabled={!canUndo}
    onclick={onundo}>{m.studio_timeline_undo()}</button
  >
  <button
    type="button"
    class="rounded-lg border border-border px-3 py-2 text-sm"
    aria-pressed={joined}
    onclick={() => onjoinedchange(!joined)}>{m.studio_timeline_keep_joined()}</button
  >
</div>
