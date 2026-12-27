<script lang="ts">
  import { copy } from '$lib/content/en';
</script>

<svelte:head>
  <title>{copy.notFound.title}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main>
  <h1>{copy.notFound.title}</h1>
  <a class="button" href="/">{copy.notFound.back}</a>
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 28px;
    max-width: var(--column);
    margin: 0 auto;
    padding: 96px var(--gutter);
    color: var(--bone);
  }

  h1 {
    font-size: clamp(38px, 6.3vw, 84px);
  }

  .button {
    border-color: var(--ember);
    background: var(--ember);
    color: var(--night);
  }
</style>
