<script lang="ts">
  import { copy } from '../../content/en';
  import Section from '../Section.svelte';
  import FilmShots from './FilmShots.svelte';
</script>

<Section id="film" ground="var(--night)" ink="var(--dawn)" stroke="var(--dawn)">
  <div class="columns top">
    <div class="stack above">
      <span class="soon">{copy.film.badge}</span>
      <h2 class="title">{copy.film.title}</h2>
    </div>
    <p class="text above">{copy.film.text}</p>
  </div>
  <FilmShots />
  <div class="today above">
    <h3>{copy.film.todayTitle}</h3>
    <p>{copy.film.today}</p>
  </div>
</Section>

<style>
  .top {
    align-items: end;
  }

  .soon {
    background: var(--dawn);
  }

  .text {
    max-width: 50ch;
  }

  .today {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px 14px;
    max-width: var(--column);
    margin: 0 auto;
  }

  h3 {
    color: var(--bone);
  }

  .today p {
    max-width: 62ch;
  }
</style>
