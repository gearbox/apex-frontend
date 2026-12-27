<script lang="ts">
  import { copy } from '../../content/en';
  import Section from '../Section.svelte';
  import Devices from './Devices.svelte';
</script>

<Section id="anywhere" ground="var(--paper)" ink="var(--night)" light stroke="var(--ember)">
  <div class="columns">
    <div class="stack above">
      <h2 class="title">{copy.anywhere.title}</h2>
      {#each copy.anywhere.text as paragraph (paragraph)}
        <p>{paragraph}</p>
      {/each}
    </div>
    <Devices />
  </div>
</Section>
