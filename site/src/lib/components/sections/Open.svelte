<!-- The visitor's line comes back, and the tram arrives as the ground is drawn. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { site } from '../../config';
  import { copy } from '../../content/en';
  import { usePage } from '../../page/context';
  import type { Frame } from '../../page/pageClock';
  import Cat from '../Cat.svelte';
  import { head } from '../CatPoses.svelte';
  import Section from '../Section.svelte';

  let { line }: { line: string } = $props();

  const { clock } = usePage();
  let slot: HTMLElement;
  let tram: HTMLElement;
  let width = 0;

  function measure() {
    width = slot.getBoundingClientRect().width;
  }

  function frame(now: Frame) {
    const away = 1 - Math.min(1, Math.max(0, (clock.progress(now, 'open') - 0.35) / 0.6));
    tram.style.transform = `translateX(${-away * width * 0.9}px)`;
  }

  onMount(() => clock.add({ measure, frame }));
</script>

<Section
  id="open"
  ground="linear-gradient(#ffa566, #ff7a45 70%)"
  ink="var(--night)"
  light
  stroke="var(--night)"
  lamp="#fff3dc"
>
  <div class="body stack above">
    <p class="before">{copy.open.before}</p>
    <h2>{line}</h2>
    <p class="after">{copy.open.after}</p>
    <a class="button" href={site.app.register}>{copy.cta}</a>
  </div>
  <div class="slot" data-slot bind:this={slot}>
    <div class="arriving" bind:this={tram}>
      <svg class="car" viewBox="0 0 560 240" aria-hidden="true">
        <use href="#tram" width="560" height="240" />
      </svg>
      <Cat section="open" side="left">
        <svg class="window" viewBox="354 60 82 76" aria-hidden="true">
          <g class="cat-peek">{@render head(383, 126, 0, false, 1.45)}</g>
        </svg>
      </Cat>
    </div>
  </div>
</Section>

<style>
  :global(#open) {
    padding-bottom: 0;
  }

  .body {
    gap: 28px;
    max-width: var(--column);
    margin: 0 auto;
  }

  .before {
    font-weight: 700;
  }

  h2 {
    max-width: 100%;
    font-size: clamp(38px, 6.6vw, 90px);
    line-height: 0.98;
    overflow-wrap: anywhere;
  }

  .after {
    font-weight: 500;
  }

  .button {
    min-height: 60px;
    padding: 0 30px;
    font-size: 20px;
  }

  .slot {
    position: relative;
    height: clamp(170px, 21vw, 260px);
    margin: 30px calc(-1 * var(--gutter)) 0;
  }

  .arriving {
    position: absolute;
    z-index: 2;
    right: 6%;
    bottom: 2px;
    height: 88%;
    aspect-ratio: 560 / 240;
  }

  .car {
    display: block;
    width: 100%;
    height: 100%;
  }

  .arriving > :global(.cat) {
    color: var(--night);
    left: 63.2%;
    top: 25%;
    width: 14.65%;
  }

  .window {
    display: block;
    width: 100%;
    overflow: hidden;
  }

  @media (max-width: 820px) {
    .arriving {
      right: 3%;
      width: 78%;
      height: auto;
    }
  }
</style>
