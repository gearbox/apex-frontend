<!--
  The line a request sends to its block. It covers its section and lands the change when it gets
  there. `finish` lands it at once, `drop` forgets it, and under reduced motion there is no flight.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { flightPath } from '../../mix/lanes';
  import { usePage } from '../../page/context';
  import type { Frame } from '../../page/pageClock';

  interface Target {
    readonly x: number;
    readonly y: number;
    readonly boxLeft: number;
  }

  const { clock } = usePage();
  /** How long the line takes to get there, in ms. */
  const FLIGHT = 620;

  let svg: SVGSVGElement;
  let path: SVGPathElement;
  let tip: SVGCircleElement;
  let shot: { start: number; length: number; land?: (() => void) | undefined } | undefined;

  export function launch(from: Element, to: Target | undefined, colour: string, land: () => void) {
    if (!to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return land();
    const section = svg.parentElement!.getBoundingClientRect();
    const button = from.getBoundingClientRect();
    path.setAttribute(
      'd',
      flightPath(
        {
          left: button.left - section.left,
          right: button.right - section.left,
          top: button.top - section.top,
          bottom: button.bottom - section.top,
        },
        { x: to.x - section.left, y: to.y - section.top },
        to.boxLeft - section.left,
      ),
    );
    const length = path.getTotalLength();
    path.style.stroke = colour;
    path.style.strokeDasharray = `${length} ${length + 9}`;
    path.style.strokeDashoffset = `${length}`;
    shot = { start: performance.now(), length, land };
  }

  export function drop() {
    shot = undefined;
    path.setAttribute('d', '');
    tip.setAttribute('r', '0');
  }

  export function finish() {
    const land = shot?.land;
    drop();
    land?.();
  }

  function frame({ now, calm }: Frame) {
    if (!shot) return;
    if (calm) return finish();
    const u = Math.max(0, (now - shot.start) / FLIGHT);
    const eased = u < 1 ? u * u * (3 - 2 * u) : 1;
    // Once it has arrived, the tail follows the head into the block.
    const offset = u < 1 ? shot.length * (1 - eased) : -shot.length * Math.min(1, (u - 1) / 0.6);
    path.style.strokeDashoffset = `${offset}`;
    const point = path.getPointAtLength(shot.length * eased);
    const over = u - 1;
    tip.setAttribute('cx', `${point.x}`);
    tip.setAttribute('cy', `${point.y}`);
    tip.setAttribute('r', `${u < 1 ? 9 : Math.max(0, 9 + 22 * over - 60 * over * over)}`);
    const { land } = shot;
    if (u >= 1 && land) {
      shot.land = undefined;
      land();
    }
    if (u > 1.65) drop();
  }

  onMount(() => clock.add({ frame }));
</script>

<svg class="flight" aria-hidden="true" bind:this={svg}>
  <path bind:this={path} />
  <circle r="0" bind:this={tip} />
</svg>

<style>
  .flight {
    position: absolute;
    inset: 0;
    z-index: 5;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  path {
    fill: none;
    stroke-width: 4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  circle {
    fill: var(--lamp);
  }
</style>
