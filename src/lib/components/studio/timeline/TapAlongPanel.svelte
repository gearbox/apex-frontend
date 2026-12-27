<script lang="ts">
  import { tick } from 'svelte';
  import type { TapTarget } from '$lib/studio/timeline/tapAlong';
  import TapButton from './TapButton.svelte';
  import * as m from '$paraglide/messages';

  let {
    target,
    lines,
    linesTotal,
    linesRemaining,
    canUndo,
    ontap,
    onundo,
    onagain,
    ondone,
  }: {
    target: TapTarget | null;
    lines: readonly { lineIndex: number; text: string }[];
    linesTotal: number;
    linesRemaining: number;
    canUndo: boolean;
    ontap: () => void;
    onundo: () => void;
    onagain: () => void;
    ondone: () => void;
  } = $props();

  const targetText = $derived(
    lines.find((line) => line.lineIndex === target?.lineIndex)?.text ?? '',
  );

  let panel = $state<HTMLDivElement>();
  const tapping = $derived(target !== null);
  $effect(() => {
    // The focused control goes away when the lines run out or come back. Focus moves to what replaces
    // it, never away from something the user chose outside the panel.
    const selector = tapping ? '#timeline-tap-button' : '[data-tap-finish]';
    void tick().then(() => {
      const active = document.activeElement;
      if (!active || active === document.body || panel?.contains(active))
        panel?.querySelector<HTMLElement>(selector)?.focus();
    });
  });
</script>

{#snippet undoButton()}
  <button
    type="button"
    class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
    disabled={!canUndo}
    onclick={onundo}>{m.studio_timeline_tap_undo()}</button
  >
{/snippet}

<div
  bind:this={panel}
  class="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-bg/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:mx-0 md:rounded-t-xl md:border md:px-5"
>
  {#if target}
    <div class="basis-full">
      <p class="text-base font-medium text-text">{targetText}</p>
      <p class="mt-1 text-xs text-text-muted">
        {m.studio_timeline_lines_timed({
          timed: String(linesTotal - linesRemaining),
          total: String(linesTotal),
        })}
      </p>
      <p class="mt-1 text-xs text-text-muted">{m.studio_timeline_tap_hint()}</p>
    </div>
    <TapButton label={m.studio_timeline_tap_next()} {ontap} />
    {@render undoButton()}
  {:else if linesRemaining === 0}
    <p class="basis-full text-sm text-text">{m.studio_timeline_tap_done()}</p>
    {@render undoButton()}
    <button
      type="button"
      class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg"
      data-tap-finish
      onclick={ondone}>{m.studio_timeline_tap_finish()}</button
    >
  {:else}
    <p class="basis-full text-sm text-text">
      {m.studio_timeline_tap_over({ count: String(linesRemaining) })}
    </p>
    {@render undoButton()}
    <button type="button" class="rounded-lg border border-border px-4 py-2" onclick={onagain}
      >{m.studio_timeline_tap_again()}</button
    >
    <button
      type="button"
      class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg"
      data-tap-finish
      onclick={ondone}>{m.studio_timeline_tap_finish()}</button
    >
  {/if}
</div>
