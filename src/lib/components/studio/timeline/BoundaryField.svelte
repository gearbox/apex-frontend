<script lang="ts">
  import { formatTimelineMsExact, parseTimelineMs } from '$lib/studio/timeline/time';
  import * as m from '$paraglide/messages';

  let {
    edge,
    valueMs,
    minMs,
    maxMs,
    minStop,
    maxStop,
    positionMs,
    oncommit,
    oninvalidchange,
  }: {
    edge: 'start' | 'end';
    valueMs: number;
    minMs: number;
    maxMs: number;
    minStop: 'audio' | 'section' | 'line' | 'length';
    maxStop: 'audio' | 'section' | 'line' | 'length';
    positionMs: number;
    oncommit: (milliseconds: number) => void;
    oninvalidchange: (invalid: boolean) => void;
  } = $props();

  let text = $state('');
  let error = $state('');
  const inputId = $props.id();
  const errorId = `${inputId}-error`;
  const edgeLabel = $derived(
    edge === 'start' ? m.studio_timeline_section_start() : m.studio_timeline_section_end(),
  );
  const stoppedByLine = $derived(
    (valueMs === minMs && minStop === 'line') || (valueMs === maxMs && maxStop === 'line'),
  );

  $effect(() => {
    const value = valueMs;
    text = formatTimelineMsExact(value);
    error = '';
  });

  export function commit(): boolean {
    const parsed = parseTimelineMs(text);
    if (parsed === null) {
      error = m.studio_timeline_time_invalid();
      oninvalidchange(true);
      return false;
    }
    if (parsed < minMs || parsed > maxMs) {
      error = m.studio_timeline_time_range({
        min: formatTimelineMsExact(minMs),
        max: formatTimelineMsExact(maxMs),
      });
      oninvalidchange(true);
      return false;
    }
    error = '';
    oninvalidchange(false);
    text = formatTimelineMsExact(parsed);
    oncommit(parsed);
    return true;
  }

  function nudge(amount: number) {
    error = '';
    oninvalidchange(false);
    const at = Math.max(minMs, Math.min(maxMs, valueMs + amount));
    text = formatTimelineMsExact(at);
    oncommit(at);
  }

  function setToPlayhead() {
    error = '';
    oninvalidchange(false);
    const at = Math.max(minMs, Math.min(maxMs, positionMs));
    text = formatTimelineMsExact(at);
    oncommit(at);
  }
</script>

<div class="space-y-1.5">
  <div class="flex flex-wrap items-center gap-2">
    <label for={inputId} class="w-12 text-sm font-medium text-text">{edgeLabel}</label>
    <input
      id={inputId}
      bind:value={text}
      inputmode="decimal"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? errorId : undefined}
      class="w-28 rounded-lg border border-border bg-bg px-2 py-2 font-mono text-sm tabular-nums text-text aria-[invalid=true]:border-danger"
      onkeydown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        commit();
      }}
      onblur={commit}
    />
    {#each [-100, -10, 10, 100] as amount (amount)}
      <button
        type="button"
        class="min-h-10 min-w-10 rounded-lg border border-border px-2 font-mono text-xs"
        aria-label={m.studio_timeline_nudge({
          edge: edgeLabel,
          amount: String(amount),
        })}
        onclick={() => nudge(amount)}>{amount > 0 ? `+${amount}` : amount}</button
      >
    {/each}
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-xs"
      aria-label={`${edgeLabel}: ${m.studio_timeline_set_playhead()}`}
      onclick={setToPlayhead}>{m.studio_timeline_set_playhead()}</button
    >
  </div>
  {#if stoppedByLine}
    <p class="ml-14 text-xs text-text-muted">{m.studio_timeline_stopped_by_line()}</p>
  {/if}
  {#if error}<p id={errorId} class="ml-14 text-xs text-danger" role="alert">{error}</p>{/if}
</div>
