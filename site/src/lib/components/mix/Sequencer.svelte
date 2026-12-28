<!--
  The yellow box: five tracks by five parts, the page's line split into one lane per track, and the
  playhead. It draws what it is given; what a tap means is `Mix.svelte`'s business.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { copy } from '../../content/en';
  import { PART_IDS, TRACK_IDS, type Mix, type PartId, type TrackId } from '../../mix/arrangement';
  import { blockPoint, lanePath, type Lanes } from '../../mix/lanes';
  import { usePage } from '../../page/context';
  import { easing, type Frame } from '../../page/pageClock';
  import Cat from '../Cat.svelte';
  import { TRACK_COLOURS } from './colours';

  let { mix, onblock }: { mix: Mix; onblock: (track: TrackId, part: PartId) => void } = $props();

  const { clock, player } = usePage();
  const { tracks, parts, partNames } = copy.mix;
  /** Where the rule under the part names runs, and the playhead starts. */
  const RULE = 51;

  let box: HTMLElement;
  let grid: HTMLElement;
  let rule: SVGPathElement;
  let playhead: SVGGElement;
  let needle: SVGPathElement;
  const paths: SVGPathElement[] = [];

  let lanes: Lanes | undefined;
  /** The drawn levels, which follow the real ones. */
  let levels: Record<TrackId, Record<PartId, number>> | undefined;
  let last: number | undefined;
  let stale = true;
  let wasPlaying = false;

  function measure() {
    const whole = grid.getBoundingClientRect();
    const blocks = grid.querySelectorAll('button');
    const first = blocks[0]!.getBoundingClientRect();
    const beside = blocks[1]!.getBoundingClientRect();
    const below = blocks[PART_IDS.length]!.getBoundingClientRect();
    const step = beside.left - first.left;
    const left = first.left - whole.left - (step - first.width) / 2;
    lanes = {
      width: whole.width,
      height: whole.height,
      left,
      step,
      top: first.top - whole.top + first.height / 2,
      gap: below.top - first.top,
      fan: whole.width - left - step * PART_IDS.length,
    };
    rule.setAttribute('d', `M${left} ${RULE}H${left + step * PART_IDS.length}`);
    needle.setAttribute('d', `M0 ${RULE}V${whole.height - 6}`);
    stale = true;
  }

  /** Move the drawn levels towards the mix. True while any of them is still on its way. */
  function follow(amount: number): boolean {
    levels ??= structuredClone(mix.levels) as Record<TrackId, Record<PartId, number>>;
    let moving = false;
    for (const track of TRACK_IDS)
      for (const part of PART_IDS) {
        const goal = mix.levels[track][part];
        const left = goal - levels[track][part];
        if (Math.abs(left) < 0.005) levels[track][part] = goal;
        else {
          levels[track][part] += left * amount;
          moving = true;
        }
      }
    return moving;
  }

  function frame({ now, view, calm }: Frame) {
    if (!lanes || !clock.visible(view, 'mix')) {
      last = undefined;
      return;
    }
    const playing = player.playing && !calm;
    const moving = follow(calm ? 1 : easing(now - (last ?? now)));
    last = now;
    if (!playing && !wasPlaying && !moving && !stale) return;
    wasPlaying = playing;
    stale = false;

    const motion = { time: playing ? now / 1000 : 0, tape: mix.tape };
    TRACK_IDS.forEach((track, row) => {
      const path = paths[row]!;
      path.setAttribute('d', lanePath(track, lanes!, levels![track], motion));
      path.style.strokeWidth = `${2 + 1.3 * Math.max(...Object.values(levels![track]))}`;
    });
    const at = lanes.left + lanes.step * (playing ? player.position() : 0);
    playhead.setAttribute('transform', `translate(${at} 0)`);
  }

  /** Where a request's line ends, in the viewport, and the box's left edge. */
  export function target(track: TrackId, part?: PartId) {
    if (!lanes) return undefined;
    const whole = grid.getBoundingClientRect();
    const point = blockPoint(lanes, track, part);
    return {
      x: whole.left + point.x,
      y: whole.top + point.y,
      boxLeft: box.getBoundingClientRect().left,
    };
  }

  /** Scroll the box up if its lower edge is under the bar. */
  export function reveal() {
    const bar = document.querySelector('[data-bar]')?.getBoundingClientRect().height ?? 0;
    const hidden = box.getBoundingClientRect().bottom - (window.innerHeight - bar);
    if (hidden <= 0) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: hidden + 12, behavior: calm ? 'auto' : 'smooth' });
  }

  $effect(() => {
    // Draw the new mix, also where no loop runs.
    if (mix) stale = true;
    clock.wake();
  });

  onMount(() => clock.add({ measure, frame }));
</script>

<div class="box above" data-slot bind:this={box}>
  <div class="grid" bind:this={grid}>
    <span></span><span></span>
    {#each PART_IDS as part (part)}<em>{parts[part]}</em>{/each}
    <span></span>
    {#each TRACK_IDS as track (track)}
      <span></span>
      <i style:color={TRACK_COLOURS[track]}>{tracks[track]}</i>
      {#each PART_IDS as part (part)}
        {@const level = mix.levels[track][part]}
        <button
          type="button"
          aria-pressed={level > 0}
          aria-label={copy.mix.block(tracks[track], partNames[part])}
          style:background={level > 0
            ? `color-mix(in srgb, ${TRACK_COLOURS[track]} ${level > 1.1 ? 30 : 15}%, transparent)`
            : 'var(--night)'}
          onclick={() => onblock(track, part)}
        ></button>
      {/each}
      <span></span>
    {/each}
    <svg class="lanes" aria-hidden="true">
      <path class="rule" bind:this={rule} />
      {#each TRACK_IDS as track, row (track)}
        <path style:stroke={TRACK_COLOURS[track]} bind:this={paths[row]} />
      {/each}
      <g bind:this={playhead}>
        <path class="needle" bind:this={needle} />
        <use href="#tram" x="-24" y="30" width="49" height="21" />
      </g>
    </svg>
  </div>
  <Cat section="mix" pose="sit" side="left" />
</div>

<style>
  .box {
    padding: 12px;
    border-radius: 16px;
    background: var(--lamp);
  }

  .grid {
    --fan: 44px;
    --label: 92px;

    position: relative;
    display: grid;
    grid-template-columns: var(--fan) var(--label) repeat(5, minmax(0, 1fr)) var(--fan);
    overflow: hidden;
    border-radius: 6px;
    background: #161922;
  }

  button {
    min-height: 58px;
    margin: 4px 3px;
    padding: 0;
    border: 1.5px solid transparent;
    border-radius: 5px;
    cursor: pointer;
    transition: background 0.25s;
  }

  button:hover {
    border-color: var(--bone);
  }

  i {
    position: relative;
    z-index: 3;
    align-self: center;
    justify-self: start;
    padding: 2px 8px 2px 6px;
    background: #161922;
    font: 700 15px/1.3 var(--text);
  }

  em {
    height: 58px;
    padding-top: 7px;
    color: var(--bone);
    font: 500 15px/1.3 var(--text);
    text-align: center;
  }

  .lanes {
    position: absolute;
    inset: 0;
    z-index: 2;
    width: 100%;
    height: 100%;
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .rule {
    stroke: var(--night-line);
    stroke-width: 3;
  }

  .needle {
    stroke: #fff3dc;
    stroke-width: 2;
  }

  .box > :global(.cat) {
    color: var(--ember);
    right: 7%;
    bottom: calc(100% - 4px);
    width: 60px;
  }

  @media (max-width: 820px) {
    .grid {
      --fan: 12px;
      --label: 60px;
    }

    button {
      min-height: 44px;
      margin: 2px 1.5px;
    }

    i {
      padding: 2px 3px;
      font-size: 13px;
    }

    em {
      height: 54px;
      font-size: 12.5px;
      letter-spacing: -0.02em;
    }
  }

  /* Stacked: the requests are right above her. She is smaller, and speaks into the gap. */
  @media (max-width: 999px) {
    .box > :global(.cat) {
      width: 46px;
    }

    .box :global(.balloon) {
      right: calc(100% + 6px);
      bottom: 20%;
    }
  }

  /* On the narrowest phones the part names would run into each other. */
  @media (max-width: 359px) {
    .box {
      padding: 8px;
    }

    .grid {
      --fan: 8px;
      --label: 52px;
    }

    em {
      font-size: 10.5px;
    }
  }
</style>
