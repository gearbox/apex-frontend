<!--
  The chosen lines, lighting up as the waveform is drawn. The cat rides the still wave. Without
  JavaScript every word is lit and there is no play button.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { copy } from '../../content/en';
  import { envelope } from '../../line/art';
  import { usePage } from '../../page/context';
  import type { Frame } from '../../page/pageClock';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';

  let { lines }: { lines: readonly string[] } = $props();

  const { clock, player } = usePage();

  /** Each line's words, and how many words come before it. */
  const sung = $derived.by(() => {
    let before = 0;
    return lines.map((line) => {
      const words = line.split(' ');
      const start = before;
      before += words.length;
      return { words, start };
    });
  });
  const total = $derived(sung.reduce((sum, { words }) => sum + words.length, 0));

  /** How many words are lit. */
  let lit = $state(Infinity);
  let mounted = $state(false);
  let slot: HTMLElement;
  let cat = $state<HTMLButtonElement>();
  let width = 0;
  let height = 0;
  let size = 0;

  function measure() {
    ({ width, height } = slot.getBoundingClientRect());
    size = cat!.offsetWidth;
  }

  function frame(now: Frame) {
    const done = clock.progress(now, 'song');
    // Word `i` lights once the progress has passed `i / total`, with a little delay.
    const count = Math.max(0, Math.ceil((done * 1.25 - 0.08) * total));
    if (count !== lit) lit = count;
    if (!clock.visible(now.view, 'song')) return;

    const u = 0.06 + 0.8 * Math.min(1, Math.max(0, (done - 0.35) / 0.6));
    const bins = player.bins();
    const level = bins ? (bins[1]! + bins[2]! + bins[4]!) / 765 : 0;
    const crest = (envelope(u - 0.02) + envelope(u) + envelope(u + 0.02)) / 3;
    const x = u * width - size / 2;
    const y = height * (0.5 - 0.4 * crest) - size * 0.68 - level * 16;
    cat!.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    cat!.classList.toggle('left', u > 0.45);
  }

  onMount(() => {
    mounted = true;
    return clock.add({ measure, frame });
  });
</script>

<Section
  id="song"
  ground="var(--ember)"
  ink="var(--night)"
  light
  stroke="var(--night)"
  lamp="#fff3dc"
>
  <div class="columns top">
    <div class="stack above">
      <h2 class="title">{copy.song.title}</h2>
      {#each copy.song.text as paragraph (paragraph)}
        <p class="text">{paragraph}</p>
      {/each}
      <button
        type="button"
        class="button"
        style:visibility={mounted ? 'visible' : 'hidden'}
        onclick={() => void player.toggle()}
      >
        {copy.play[player.status]}
      </button>
    </div>
    <p class="words above">
      {#each sung as { words, start }, row (row)}
        <span class="row">
          {#each words as word, index (index)}
            <span class="word" class:on={start + index < lit}>{`${word} `}</span>
          {/each}
        </span>
      {/each}
    </p>
  </div>
  <div class="slot" class:riding={mounted} data-slot bind:this={slot}>
    <Cat section="song" pose="walk" bind:element={cat} />
  </div>
</Section>

<style>
  .top {
    align-items: start;
  }

  .text {
    font-weight: 500;
  }

  .words {
    font: 800 clamp(25px, 2.5vw, 33px) / 1.2 var(--display);
    letter-spacing: -0.025em;
  }

  .row {
    display: block;
  }

  .word {
    color: #8e2f1c;
    transition: color 0.25s;
  }

  .word.on {
    color: var(--night);
  }

  .slot {
    position: relative;
    height: clamp(190px, 24vw, 300px);
    margin: 40px calc(-1 * var(--gutter)) 0;
  }

  .slot > :global(.cat) {
    color: var(--night);
    /* Where she sits without JavaScript. */
    left: 45%;
    top: 10%;
    width: clamp(66px, 7vw, 92px);
  }

  /* With it, every frame places her from the corner. */
  .slot.riding > :global(.cat) {
    left: 0;
    top: 0;
  }
</style>
