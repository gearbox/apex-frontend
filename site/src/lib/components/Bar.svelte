<!--
  The bar at the bottom: play, the sections, the small tram that shows how far the page is, and the
  cats found so far. Without JavaScript the links still work, and there is no play button.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { copy } from '../content/en';
  import { usePage } from '../page/context';
  import type { Frame } from '../page/pageClock';
  import { barProgress } from '../scroll/progress';
  import { SECTION_IDS, type SectionId } from '../sections';

  const { clock, player, cats } = usePage();
  /** The first and the last section need no link. */
  const links = SECTION_IDS.slice(1, -1);

  let mounted = $state(false);
  let active = $state<SectionId>('start');
  let done: HTMLElement;
  let tram: HTMLElement;

  function frame(now: Frame) {
    const progress = barProgress(now.view, clock.spans);
    done.style.transform = `scaleX(${progress})`;
    // The carrier is as wide as the track without the tram, so 100% is the far end.
    tram.style.transform = `translateX(${progress * 100}%)`;
    if (now.active !== active) active = now.active;
  }

  onMount(() => {
    mounted = true;
    return clock.add({ frame });
  });
</script>

<div class="bar" data-bar>
  <button
    type="button"
    class="play"
    style:visibility={mounted ? 'visible' : 'hidden'}
    onclick={() => void player.toggle()}
  >
    <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <path d={player.status === 'idle' ? 'M4 2L16 9L4 16Z' : 'M3 3h12v12H3z'} fill="#0F1117" />
    </svg>
    {copy.play[player.status]}
  </button>
  <nav aria-label={copy.bar.label}>
    <span class="rail" aria-hidden="true"></span>
    <span class="rail done" aria-hidden="true" bind:this={done}></span>
    <span class="track" aria-hidden="true">
      <span class="tram" bind:this={tram}>
        <svg viewBox="0 0 560 240" width="37" height="16">
          <use href="#tram" width="560" height="240" />
        </svg>
      </span>
    </span>
    <span class="now">{copy.bar[active]}</span>
    {#each links as id (id)}
      <a href="#{id}" aria-current={active === id ? 'true' : undefined}>{copy.bar[id]}</a>
    {/each}
  </nav>
  {#if cats.size}
    <span class="cats">{copy.bar.cats(cats.size, SECTION_IDS.length)}</span>
  {/if}
</div>

<style>
  .bar {
    position: sticky;
    bottom: 0;
    z-index: 9;
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 6px max(var(--gutter), env(safe-area-inset-right))
      max(6px, env(safe-area-inset-bottom)) max(var(--gutter), env(safe-area-inset-left));
    border-top: 1px solid var(--night-line);
    background: var(--night);
    color: var(--bone);
  }

  .play {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 16px 0 12px;
    border: 0;
    border-radius: 4px;
    background: var(--ember);
    color: var(--night);
    font: 700 15px/1 var(--text);
    cursor: pointer;
  }

  nav {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    height: 52px;
  }

  .rail {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 5px;
    height: 2px;
    background: var(--night-line);
  }

  .done {
    background: var(--ember);
    transform: scaleX(0);
    transform-origin: left;
  }

  /* Clips the carrier, which reaches past the far end. */
  .track {
    position: absolute;
    z-index: 2;
    left: 0;
    right: 0;
    bottom: 6px;
    overflow: clip;
    pointer-events: none;
  }

  .tram {
    display: block;
    width: calc(100% - 37px);
  }

  .tram svg {
    display: block;
  }

  .now {
    display: none;
    width: 100%;
    padding-bottom: 20px;
    font-size: 15px;
    font-weight: 500;
    text-align: right;
  }

  a {
    position: relative;
    z-index: 1;
    display: grid;
    flex: 1;
    place-items: center;
    min-height: 52px;
    padding-bottom: 20px;
    color: var(--bone-dim);
    font-size: 14px;
    text-decoration: none;
  }

  a[aria-current],
  a:hover {
    color: var(--bone);
  }

  .cats {
    flex: none;
    color: var(--lamp);
    font-size: 14px;
    font-weight: 500;
  }

  @media (max-width: 899px) {
    .now {
      display: block;
    }

    a {
      display: none;
    }
  }

  /* Nine equal cells are tight here: the longest name must still fit in one. */
  @media (min-width: 900px) and (max-width: 999px) {
    a {
      font-size: 13px;
    }
  }

  /* No room beside the section's name on a phone: the counter sits on top of the bar. */
  @media (max-width: 599px) {
    .cats {
      position: absolute;
      right: var(--gutter);
      bottom: 100%;
      padding: 3px 10px;
      border: 1px solid var(--night-line);
      border-bottom: 0;
      border-radius: 8px 8px 0 0;
      background: var(--night);
      pointer-events: none;
    }
  }
</style>
