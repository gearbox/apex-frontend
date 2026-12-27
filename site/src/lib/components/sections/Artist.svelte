<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import { copy } from '../../content/en';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';

  const { questions } = copy.artist;

  let asked = $state(0);
  /** The answers that were kept, by question. */
  const diary = new SvelteSet<number>();
  const kept = $derived(diary.has(asked));
</script>

<Section id="artist" ground="var(--night)" ink="var(--bone)" stroke="var(--ember)">
  <div class="columns">
    <div class="slot" data-slot>
      <Cat section="artist" pose="reach" />
    </div>
    <div class="stack above">
      <h2 class="title">{copy.artist.title}</h2>
      <p>{copy.artist.text}</p>
      <div class="interview">
        <h3>{copy.artist.interview}</h3>
        <div class="questions">
          {#each questions as { question }, index (question)}
            <button
              type="button"
              class="choice"
              aria-pressed={index === asked}
              onclick={() => (asked = index)}
            >
              {question}
            </button>
          {/each}
        </div>
        <p class="answer" aria-live="polite">{questions[asked]!.answer}</p>
        <div class="keep">
          <button
            type="button"
            class="choice"
            aria-pressed={kept}
            onclick={() => (kept ? diary.delete(asked) : diary.add(asked))}
          >
            {kept ? copy.artist.kept : copy.artist.keep}
          </button>
          <span>{copy.artist.diary(diary.size)}</span>
        </div>
      </div>
    </div>
  </div>
</Section>

<style>
  .slot {
    position: relative;
    width: 100%;
    max-width: 520px;
    aspect-ratio: 1;
    margin: 0 auto;
  }

  .slot > :global(.cat) {
    color: var(--ember);
    left: 9%;
    bottom: -3%;
    width: 16%;
  }

  .interview {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    padding-top: 8px;
  }

  .questions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  /* Room for the longest answer, so that nothing below it jumps. */
  .answer {
    min-height: 5em;
    color: #ffc79a;
    font: 700 clamp(22px, 2.5vw, 30px) / 1.22 var(--display);
    letter-spacing: -0.01em;
  }

  .keep {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
  }

  .keep span {
    color: var(--bone-dim);
    font-size: 16px;
  }
</style>
