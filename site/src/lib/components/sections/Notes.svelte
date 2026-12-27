<script lang="ts">
  import { copy } from '../../content/en';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';
</script>

<Section id="notes" ground="var(--brick)" ink="var(--peach)" stroke="var(--ember)">
  <div class="body above">
    <h2 class="title">{copy.notes.title}</h2>
    <dl>
      {#each copy.notes.items as { question, answer } (question)}
        <div>
          <dt>{question}</dt>
          <dd>{answer}</dd>
        </div>
      {/each}
    </dl>
  </div>
  <Cat section="notes" pose="sit" side="left" />
</Section>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 44px;
    max-width: var(--column);
    margin: 0 auto;
  }

  dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
    gap: 34px 56px;
  }

  dt {
    padding-bottom: 8px;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.3;
  }

  :global(#notes > .cat) {
    color: var(--night);
    right: calc(var(--gutter) + 6px);
    bottom: 0;
    width: 54px;
  }
</style>
