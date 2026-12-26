<script lang="ts">
  import { formatTimelineMsExact, parseTimelineMs } from '$lib/studio/timeline/time';
  import type { BoundaryLimits } from '$lib/studio/timeline/boundaries';
  import * as m from '$paraglide/messages';

  let {
    edge,
    valueMs,
    minMs,
    maxMs,
    minStop,
    maxStop,
    onmove,
    onplayhead,
  }: {
    edge: 'start' | 'end';
    valueMs: number;
    minMs: number;
    maxMs: number;
    minStop: BoundaryLimits['minStop'];
    maxStop: BoundaryLimits['maxStop'];
    /** Move the boundary; the edit itself stops at the limits. */
    onmove: (milliseconds: number) => void;
    onplayhead: () => void;
  } = $props();

  /** Typed text that isn't applied yet, with the reason when it can't be. */
  let typed = $state<{ text: string; error: string } | null>(null);
  $effect.pre(() => {
    // The boundary moved in another way (a drag, Undo, Fill gaps): the text no longer applies.
    void valueMs;
    typed = null;
  });
  let input = $state<HTMLInputElement>();
  const inputId = $props.id();
  const errorId = `${inputId}-error`;
  const edgeLabel = $derived(
    edge === 'start' ? m.studio_timeline_section_start() : m.studio_timeline_section_end(),
  );
  const stoppedByLine = $derived(
    (valueMs === minMs && minStop === 'line') || (valueMs === maxMs && maxStop === 'line'),
  );

  /** Apply typed text. False when it isn't a usable time: the text stays, with the reason. */
  export function commit(): boolean {
    if (!typed) return true;
    const milliseconds = parseTimelineMs(typed.text);
    const error =
      milliseconds === null
        ? m.studio_timeline_time_invalid()
        : milliseconds < minMs || milliseconds > maxMs
          ? m.studio_timeline_time_range({
              min: formatTimelineMsExact(minMs),
              max: formatTimelineMsExact(maxMs),
            })
          : '';
    if (error || milliseconds === null) {
      typed = { ...typed, error };
      return false;
    }
    typed = null;
    onmove(milliseconds);
    return true;
  }

  /** Whether there is typed text that isn't applied yet. */
  export function hasTyped(): boolean {
    return typed !== null;
  }

  export function focus(): void {
    input?.focus();
  }

  function replaceTyped(move: () => void) {
    typed = null;
    move();
  }
</script>

<div class="space-y-1.5">
  <div class="flex flex-wrap items-center gap-2">
    <label for={inputId} class="w-12 text-sm font-medium text-text">{edgeLabel}</label>
    <input
      id={inputId}
      bind:this={input}
      value={typed?.text ?? formatTimelineMsExact(valueMs)}
      oninput={(event) => (typed = { text: event.currentTarget.value, error: '' })}
      inputmode="decimal"
      aria-invalid={typed?.error ? 'true' : undefined}
      aria-describedby={typed?.error ? errorId : undefined}
      class="w-28 rounded-lg border border-border bg-bg px-2 py-2 font-mono text-sm tabular-nums text-text aria-[invalid=true]:border-danger"
      onkeydown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        commit();
      }}
      onblur={() => commit()}
    />
    {#each [-100, -10, 10, 100] as amount (amount)}
      <button
        type="button"
        class="min-h-10 min-w-10 rounded-lg border border-border px-2 font-mono text-xs"
        aria-label={m.studio_timeline_nudge({
          edge: edgeLabel,
          amount: String(amount),
        })}
        onclick={() => replaceTyped(() => onmove(valueMs + amount))}
        >{amount > 0 ? `+${amount}` : amount}</button
      >
    {/each}
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-xs"
      aria-label={`${edgeLabel}: ${m.studio_timeline_set_playhead()}`}
      onclick={() => replaceTyped(onplayhead)}>{m.studio_timeline_set_playhead()}</button
    >
  </div>
  {#if stoppedByLine}
    <p class="ml-14 text-xs text-text-muted">{m.studio_timeline_stopped_by_line()}</p>
  {/if}
  {#if typed?.error}<p id={errorId} class="ml-14 text-xs text-danger" role="alert">
      {typed.error}
    </p>{/if}
</div>
