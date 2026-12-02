<script lang="ts">
  import { isDesktop } from '$lib/utils/breakpoints';
  import { downsamplePeaks } from '$lib/media/peaks';
  import { formatCountdown } from '$lib/utils/format';
  import * as m from '$paraglide/messages';

  let {
    variant,
    currentTime,
    duration,
    peaks = null,
    disabled = false,
    elapsedLabel,
    onseek,
  }: {
    variant: 'full' | 'compact';
    currentTime: number;
    duration: number;
    peaks?: readonly number[] | null;
    disabled?: boolean;
    elapsedLabel?: string;
    onseek: (time: number) => void;
  } = $props();

  let dragging = $state(false);
  const barCount = $derived($isDesktop ? 160 : 96);
  const bars = $derived(variant === 'full' ? downsamplePeaks(peaks ?? [], barCount) : []);
  const progress = $derived(duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0);

  function seekTo(time: number) {
    if (disabled || !Number.isFinite(duration) || duration <= 0) return;
    onseek(Math.min(duration, Math.max(0, time)));
  }

  function seekFromPointer(event: PointerEvent) {
    const rect =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget.getBoundingClientRect()
        : null;
    if (disabled || !rect || rect.width <= 0 || duration <= 0) return;
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seekTo(fraction * duration);
  }

  function handlePointerDown(event: PointerEvent) {
    if (disabled || duration <= 0) return;
    event.preventDefault();
    dragging = true;
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.setPointerCapture) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    seekFromPointer(event);
  }

  function handlePointerMove(event: PointerEvent) {
    if (!disabled && dragging) seekFromPointer(event);
  }

  function handlePointerUp(event: PointerEvent) {
    if (disabled || !dragging) return;
    seekFromPointer(event);
    dragging = false;
    if (
      event.currentTarget instanceof HTMLElement &&
      event.currentTarget.hasPointerCapture?.(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (disabled) return;
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowLeft':
        next = currentTime - 5;
        break;
      case 'ArrowRight':
        next = currentTime + 5;
        break;
      case 'PageDown':
        next = currentTime - 15;
        break;
      case 'PageUp':
        next = currentTime + 15;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = duration;
        break;
    }
    if (next !== null) {
      event.preventDefault();
      seekTo(next);
    }
  }
</script>

<div
  class="relative touch-none select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
  class:h-10={variant === 'full'}
  class:h-2={variant === 'compact'}
  role="slider"
  aria-label={m.audio_seek_label()}
  aria-valuemin={0}
  aria-valuemax={duration}
  aria-valuenow={currentTime}
  aria-valuetext={elapsedLabel ??
    m.audio_position({
      elapsed: formatCountdown(currentTime * 1000),
      total: formatCountdown(duration * 1000),
    })}
  aria-disabled={disabled ? 'true' : undefined}
  tabindex="0"
  onkeydown={handleKeydown}
  onpointerdown={handlePointerDown}
  onpointermove={handlePointerMove}
  onpointerup={handlePointerUp}
  onpointercancel={() => (dragging = false)}
>
  {#if variant === 'full'}
    <svg
      class="h-full w-full"
      viewBox={`0 0 ${barCount} 32`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {#each bars as amplitude, index (index)}
        {@const height = Math.max(1, amplitude * 28)}
        <rect
          x={index + 0.18}
          y={(32 - height) / 2}
          width="0.64"
          {height}
          rx="0.32"
          class={index < progress * bars.length ? 'fill-accent' : 'fill-border'}
        />
      {/each}
    </svg>
  {:else}
    <div class="absolute inset-0 overflow-hidden rounded-full bg-border">
      <div class="h-full rounded-full bg-accent" style={`width: ${progress * 100}%`}></div>
    </div>
  {/if}
</div>
