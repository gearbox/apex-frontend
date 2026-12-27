<script lang="ts">
  import { copy } from '../../content/en';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';

  interface Props {
    /** Which version of each line is chosen. */
    picks: number[];
    lines: readonly string[];
  }

  let { picks = $bindable(), lines }: Props = $props();
</script>

<Section
  id="lyrics"
  ground="var(--lamp)"
  ink="var(--night)"
  light
  stroke="var(--night)"
  lamp="var(--ember)"
>
  <div class="body above">
    <div class="intro">
      <h2 class="title">{copy.lyrics.title}</h2>
      <p>{copy.lyrics.text}</p>
    </div>
    <div>
      {#each lines as line, index (index)}
        <button
          type="button"
          class="line-of-song"
          onclick={() => (picks[index] = 1 - picks[index]!)}
        >
          {line}
        </button>
      {/each}
    </div>
    <p class="hint">{copy.lyrics.hint}</p>
  </div>
  <div class="slot" data-slot>
    <Cat section="lyrics" pose="sit" side="left" />
  </div>
</Section>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 40px;
    max-width: var(--column);
    margin: 0 auto;
  }

  .intro {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(400px, 100%), 1fr));
    gap: 20px 72px;
    align-items: end;
  }

  .intro p {
    max-width: 50ch;
  }

  .line-of-song {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 0.1em 0;
    border: 0;
    background: none;
    color: inherit;
    font: 800 clamp(25px, 3.5vw, 46px) / 1.12 var(--display);
    letter-spacing: -0.025em;
    text-align: left;
    text-wrap: balance;
    cursor: pointer;
  }

  .line-of-song:hover {
    color: #8e2f1c;
  }

  .hint {
    font-size: 16px;
    font-weight: 500;
  }

  .slot {
    position: relative;
    height: 96px;
    margin: 26px calc(-1 * var(--gutter)) 0;
  }

  .slot > :global(.cat) {
    color: var(--night);
    right: 11%;
    top: -16px;
    width: 56px;
  }
</style>
