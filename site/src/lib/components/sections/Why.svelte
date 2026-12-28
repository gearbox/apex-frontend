<script lang="ts">
  import { copy } from '../../content/en';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';
</script>

<Section id="why" ground="var(--brick)" ink="var(--peach)" stroke="var(--ember)">
  <div class="columns">
    <div class="stack above">
      <h2 class="title">{copy.why.title}</h2>
      {#each copy.why.text as paragraph (paragraph)}
        <p>{paragraph}</p>
      {/each}
    </div>
    <div class="slot" data-slot>
      <div class="scraps above" aria-hidden="true">
        {#each copy.why.scraps as scrap (scrap)}
          <span>{scrap}</span>
        {/each}
      </div>
      <Cat section="why" pose="play" />
    </div>
  </div>
</Section>

<style>
  .slot {
    position: relative;
    width: 100%;
    aspect-ratio: 5 / 4;
  }

  .scraps {
    position: absolute;
    inset: 0;
    color: var(--night);
    font-size: 15px;
    font-weight: 500;
    line-height: 1.3;
  }

  span {
    position: absolute;
    padding: 10px 14px;
  }

  span:nth-child(1) {
    left: 1%;
    top: 22%;
    background: var(--peach);
    transform: rotate(-5deg);
  }

  span:nth-child(2) {
    right: 3%;
    top: 4%;
    background: var(--lamp);
    transform: rotate(4deg);
  }

  span:nth-child(3) {
    left: 32%;
    top: 45%;
    background: var(--ember);
    transform: rotate(-2deg);
  }

  span:nth-child(4) {
    left: 4%;
    bottom: 3%;
    background: var(--dawn);
    transform: rotate(3deg);
  }

  span:nth-child(5) {
    right: 1%;
    bottom: 17%;
    background: var(--peach);
    transform: rotate(-4deg);
  }

  .slot > :global(.cat) {
    color: var(--night);
    left: 44%;
    bottom: 53.5%;
    width: 23%;
  }
</style>
