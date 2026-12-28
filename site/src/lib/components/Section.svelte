<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { usePage } from '../page/context';
  import type { SectionId } from '../sections';
  import Line from './Line.svelte';

  interface Props {
    id: SectionId;
    ground: string;
    ink: string;
    /** A light ground, where the focus outline must be dark. */
    light?: boolean;
    /** Colours of the line and of the lamp at its tip. */
    stroke: string;
    lamp?: string;
    children: Snippet;
  }

  let { id, ground, ink, light = false, stroke, lamp = 'var(--lamp)', children }: Props = $props();

  const { clock } = usePage();
  let element: HTMLElement;

  onMount(() => clock.section(id, element));
</script>

<section
  {id}
  class="section"
  class:light
  style:background={ground}
  style:color={ink}
  bind:this={element}
>
  {@render children()}
  <Line {id} {stroke} {lamp} />
</section>

<style>
  .section {
    position: relative;
    isolation: isolate;
    overflow: clip;
    padding: clamp(72px, 8vw, 104px) var(--gutter);
  }
</style>
