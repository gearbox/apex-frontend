<script lang="ts">
  import { copy } from '../../content/en';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';
</script>

<Section id="release" ground="var(--dawn)" ink="var(--night)" light stroke="var(--ember)">
  <div class="columns">
    <div class="art">
      <div class="record" data-slot>
        <div class="disc"></div>
        <div class="label above"><span></span></div>
      </div>
      <Cat section="release" pose="curl" turns />
      <div class="cover above">
        <svg viewBox="-60 -50 120 100" aria-hidden="true">
          <path
            d="M0 -4C-14 -40 -58 -44 -56 -14C-55 6 -24 10 0 4C24 10 55 6 56 -14C58 -44 14 -40 0 -4Z"
            fill="#5E1A18"
          />
          <path
            d="M0 2C-24 6 -42 24 -30 38C-18 48 -4 26 0 8C4 26 18 48 30 38C42 24 24 6 0 2Z"
            fill="#8E2F1C"
          />
          <circle cx="-34" cy="-16" r="8" fill="#F5B94A" />
          <circle cx="34" cy="-16" r="8" fill="#F5B94A" />
          <rect x="-4" y="-18" width="8" height="42" rx="4" fill="#0F1117" />
          <path
            d="M-2 -17Q-6 -34 -16 -38M2 -17Q6 -34 16 -38"
            fill="none"
            stroke="#0F1117"
            stroke-width="2"
          />
        </svg>
        <span>{copy.release.coverArtist}</span>
        <span>{copy.release.coverTitle}</span>
      </div>
    </div>
    <div class="stack above">
      <h2 class="title">{copy.release.title}</h2>
      {#each copy.release.text as paragraph (paragraph)}
        <p>{paragraph}</p>
      {/each}
    </div>
  </div>
</Section>

<style>
  .art {
    position: relative;
    width: 100%;
    max-width: 560px;
    aspect-ratio: 5 / 4;
    margin: 0 auto;
  }

  .record,
  .art > :global(.orbit) {
    position: absolute;
    right: 0;
    top: 6%;
    width: 70%;
    aspect-ratio: 1;
  }

  .art > :global(.orbit) {
    animation: turn 14s linear infinite;
  }

  .art :global(.orbit .cat) {
    color: var(--dawn);
    right: 4%;
    top: 37%;
    width: 25%;
  }

  /* The balloon doesn't turn with her. */
  .art > :global(.loose) {
    right: 2%;
    top: 0;
  }

  .disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: var(--night);
  }

  .label {
    position: absolute;
    inset: 35%;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--lamp);
  }

  .label span {
    width: 12%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--dawn);
  }

  .cover {
    position: absolute;
    z-index: 3;
    left: 0;
    top: 10%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 62%;
    aspect-ratio: 1;
    overflow: hidden;
    padding: 6%;
    background: var(--ember);
    transform: rotate(-3deg);
  }

  .cover svg {
    position: absolute;
    left: 11%;
    top: 19%;
    width: 78%;
  }

  .cover span {
    position: relative;
    font: 800 clamp(17px, 2.1vw, 27px) / 1 var(--display);
    letter-spacing: -0.025em;
  }

  @keyframes turn {
    to {
      transform: rotate(360deg);
    }
  }
</style>
