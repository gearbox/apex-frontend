<!--
  The page's line through one section. It needs JavaScript: without it the line is absent, and the
  page reads well all the same. The section marks its drawing area with `data-slot`, and the start
  section marks the height of the overhead wire with `data-wire-anchor`.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { routePath, type RouteInput } from '../line/route';
  import { usePage } from '../page/context';
  import type { Frame } from '../page/pageClock';
  import type { SectionId } from '../sections';

  let { id, stroke, lamp }: { id: SectionId; stroke: string; lamp: string } = $props();

  const { clock, player } = usePage();
  const SAMPLES = 400;

  let svg: SVGSVGElement;
  let path: SVGPathElement;
  let tip: SVGCircleElement;

  let input: RouteInput | undefined;
  let length = 0;
  let points: DOMPoint[] = [];
  let shown: number | undefined;
  /** The waveform is following the sound: no dash, no lamp. */
  let live = false;

  function measure() {
    const section = svg.parentElement!;
    const box = section.getBoundingClientRect();
    const slot = section.querySelector('[data-slot]')?.getBoundingClientRect();
    const wire = section.querySelector('[data-wire-anchor]')?.getBoundingClientRect();
    input = {
      width: box.width,
      height: box.height,
      // Every section has the page's gutter as its side padding.
      gutter: parseFloat(getComputedStyle(section).paddingLeft),
      slot: slot && {
        x: slot.left - box.left,
        y: slot.top - box.top,
        width: slot.width,
        height: slot.height,
      },
      wireY: wire && wire.top - box.top,
    };
    draw(input);
  }

  function draw(at: RouteInput) {
    path.setAttribute('d', routePath(id, at));
    length = path.getTotalLength();
    path.style.strokeDasharray = `${length} ${length + 9}`;
    points = Array.from({ length: SAMPLES + 1 }, (_, i) =>
      path.getPointAtLength((length * i) / SAMPLES),
    );
    shown = undefined;
    live = false;
  }

  function frame(now: Frame) {
    if (!input) return;
    if (id === 'song' && !now.calm && player.playing) {
      if (!clock.visible(now.view, id)) return;
      path.setAttribute('d', routePath(id, { ...input, bins: player.bins() }));
      if (!live) {
        path.style.strokeDasharray = 'none';
        tip.setAttribute('r', '0');
        live = true;
      }
      return;
    }
    if (live) draw(input);
    const done = clock.progress(now, id);
    if (done === shown) return;
    shown = done;
    path.style.strokeDashoffset = `${length * (1 - done)}`;
    const point = points[Math.round(done * SAMPLES)]!;
    tip.setAttribute('cx', `${point.x}`);
    tip.setAttribute('cy', `${point.y}`);
    tip.setAttribute('r', done > 0.002 && done < 0.998 ? '8' : '0');
  }

  onMount(() => clock.add({ measure, frame }));
</script>

<svg class="line" aria-hidden="true" bind:this={svg}>
  <path style:stroke bind:this={path} />
  <circle r="0" style:fill={lamp} bind:this={tip} />
</svg>

<style>
  .line {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 1;
    overflow: visible;
    pointer-events: none;
  }

  path {
    fill: none;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
