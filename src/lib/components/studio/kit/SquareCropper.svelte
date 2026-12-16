<script lang="ts">
  import { panCrop, zoomCrop, type Point, type SquareCrop } from '$lib/studio/cropMath';
  import type { ArtworkBitmap } from '$lib/studio/artworkEncode';
  import { ARTWORK_MIN_EDGE } from '$lib/studio/artwork';
  import { SvelteMap } from 'svelte/reactivity';
  import * as m from '$paraglide/messages';

  let {
    bitmap,
    alt,
    crop,
    disabled = false,
    oncrop,
  }: {
    bitmap: ArtworkBitmap;
    alt: string;
    crop: SquareCrop;
    disabled?: boolean;
    oncrop: (crop: SquareCrop) => void;
  } = $props();

  const helpId = $props.id();
  let preview: HTMLCanvasElement | undefined = $state();
  let frameSize = $state(1);
  let previewEdge = $state(600);
  let pointers = new SvelteMap<number, Point>();
  let pinchStartDistance = 0;
  let pinchStartCrop: SquareCrop | null = null;
  let pinchFocus: Point | null = null;
  let pinchCenter: Point | null = null;
  let maxSize = $derived(Math.min(bitmap.width, bitmap.height));
  let minSize = $derived(Math.min(ARTWORK_MIN_EDGE, maxSize));
  let zoomValue = $derived(
    maxSize === minSize ? 0 : Math.round(((maxSize - crop.size) / (maxSize - minSize)) * 100),
  );

  function redraw(): void {
    const canvas = preview;
    const current = crop;
    if (!canvas) return;
    const edge = previewEdge;
    canvas.width = edge;
    canvas.height = edge;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, edge, edge);
    context.drawImage(bitmap, current.x, current.y, current.size, current.size, 0, 0, edge, edge);
  }

  function clearGesture(): void {
    pointers.clear();
    pinchStartDistance = 0;
    pinchStartCrop = null;
    pinchFocus = null;
    pinchCenter = null;
  }

  $effect(() => {
    const canvas = preview;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const cssEdge = canvas.clientWidth;
      const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
      previewEdge = Math.max(1, Math.min(1200, Math.round((cssEdge || 600) * dpr)));
    };
    const observer = new ResizeObserver(updateSize);
    observer.observe(canvas);
    updateSize();
    return () => observer.disconnect();
  });

  $effect(() => {
    if (disabled) clearGesture();
  });

  $effect(() => {
    void crop.x;
    void crop.y;
    void crop.size;
    void previewEdge;
    redraw();
  });

  function localPoint(event: PointerEvent): Point {
    const rect = preview?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    frameSize = rect.width || 1;
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function sourcePoint(point: Point): Point {
    return {
      x: crop.x + (point.x / frameSize) * crop.size,
      y: crop.y + (point.y / frameSize) * crop.size,
    };
  }

  function distance(a: Point, b: Point): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function midpoint(a: Point, b: Point): Point {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function startPointer(event: PointerEvent): void {
    if (disabled) return;
    event.preventDefault();
    preview?.setPointerCapture(event.pointerId);
    const point = localPoint(event);
    pointers.set(event.pointerId, point);
    if (pointers.size === 2) {
      const [first, second] = [...pointers.values()] as [Point, Point];
      pinchStartDistance = Math.max(1, distance(first, second));
      pinchStartCrop = { ...crop };
      pinchFocus = sourcePoint(midpoint(first, second));
      pinchCenter = midpoint(first, second);
    }
  }

  function movePointer(event: PointerEvent): void {
    if (disabled) return;
    if (!pointers.has(event.pointerId)) return;
    event.preventDefault();
    const point = localPoint(event);
    const previous = pointers.get(event.pointerId)!;
    pointers.set(event.pointerId, point);
    if (pointers.size >= 2 && pinchStartCrop && pinchFocus && pinchCenter) {
      const [first, second] = [...pointers.values()] as [Point, Point];
      const center = midpoint(first, second);
      const zoomed = zoomCrop(
        pinchStartCrop,
        distance(first, second) / pinchStartDistance,
        pinchFocus,
        bitmap.width,
        bitmap.height,
      );
      const moved = panCrop(
        zoomed,
        ((pinchCenter.x - center.x) * zoomed.size) / frameSize,
        ((pinchCenter.y - center.y) * zoomed.size) / frameSize,
        bitmap.width,
        bitmap.height,
      );
      oncrop(moved);
      return;
    }
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    oncrop(
      panCrop(
        crop,
        (-dx * crop.size) / frameSize,
        (-dy * crop.size) / frameSize,
        bitmap.width,
        bitmap.height,
      ),
    );
  }

  function endPointer(event: PointerEvent): void {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) {
      pinchStartCrop = null;
      pinchFocus = null;
      pinchCenter = null;
    }
  }

  function zoomAt(factor: number): void {
    oncrop(
      zoomCrop(
        crop,
        factor,
        { x: crop.x + crop.size / 2, y: crop.y + crop.size / 2 },
        bitmap.width,
        bitmap.height,
      ),
    );
  }

  function onWheel(event: WheelEvent): void {
    if (disabled) return;
    event.preventDefault();
    zoomAt(event.deltaY < 0 ? 1.08 : 1 / 1.08);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (disabled) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomAt(1.1);
    } else if (event.key === '-') {
      event.preventDefault();
      zoomAt(1 / 1.1);
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const step = crop.size * (event.shiftKey ? 0.1 : 0.01);
      oncrop(
        panCrop(
          crop,
          event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
          event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0,
          bitmap.width,
          bitmap.height,
        ),
      );
    }
  }

  function onZoomInput(event: Event): void {
    if (disabled) return;
    const value = Number((event.currentTarget as HTMLInputElement).value);
    const targetSize = maxSize - (value / 100) * (maxSize - minSize);
    oncrop(
      zoomCrop(
        crop,
        crop.size / targetSize,
        { x: crop.x + crop.size / 2, y: crop.y + crop.size / 2 },
        bitmap.width,
        bitmap.height,
      ),
    );
  }
</script>

<div class="space-y-3">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="aspect-square w-full touch-none rounded-xl bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    role="application"
    aria-label={alt}
    aria-describedby={helpId}
    aria-disabled={disabled}
    tabindex="0"
    class:opacity-60={disabled}
    onkeydown={onKeydown}
  >
    <canvas
      bind:this={preview}
      class="aspect-square w-full rounded-xl object-contain"
      aria-hidden="true"
      onpointerdown={startPointer}
      onpointermove={movePointer}
      onpointerup={endPointer}
      onpointercancel={endPointer}
      onwheel={onWheel}
    ></canvas>
  </div>
  <p id={helpId} class="sr-only">{m.studio_artwork_pan_help()}</p>
  <label class="block text-sm font-medium" for="artwork-zoom">{m.studio_artwork_zoom()}</label>
  <input
    id="artwork-zoom"
    class="min-h-11 w-full accent-accent"
    type="range"
    min="0"
    max="100"
    step="1"
    value={zoomValue}
    aria-label={m.studio_artwork_zoom()}
    {disabled}
    oninput={onZoomInput}
  />
</div>
