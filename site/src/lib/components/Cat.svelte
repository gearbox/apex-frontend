<!--
  One cat. The section places and sizes her (`.cat`) and picks her outline with `color`. She is a
  drawing until the page is mounted. Put her after whatever she sits on, and never inside a link.
-->
<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { copy } from '../content/en';
  import { usePage } from '../page/context';
  import type { SectionId } from '../sections';
  import { POSES, type Pose } from './CatPoses.svelte';

  interface Props {
    section: SectionId;
    pose?: Pose;
    /** Which side of her the balloon opens to. */
    side?: 'left' | 'right';
    /** She turns with something: the wrapper `.orbit` turns, and the balloon stays out of it. */
    turns?: boolean;
    element?: HTMLButtonElement;
    /** Her own drawing, instead of a pose. */
    children?: Snippet;
  }

  let {
    section,
    pose,
    side = 'right',
    turns = false,
    element = $bindable(),
    children,
  }: Props = $props();

  const { player, cats } = usePage();
  const cat = $derived(copy.cats[section]);
  const found = $derived(cats.has(section));
  let mounted = $state(false);

  onMount(() => void (mounted = true));

  function pet() {
    player.meow();
    cats.add(section);
  }
</script>

{#snippet button()}
  <button
    type="button"
    class="cat"
    class:left={side === 'left'}
    aria-label={found ? `${cat.label}. ${cat.says}` : cat.label}
    disabled={!mounted}
    onclick={pet}
    bind:this={element}
  >
    {#if children}
      {@render children()}
    {:else}
      <svg class="pose" viewBox={pose && POSES[pose]} aria-hidden="true">
        <use href="#cat-{pose}" />
      </svg>
    {/if}
    {#if found && !turns}<b class="balloon">{cat.says}</b>{/if}
  </button>
{/snippet}

{#if turns}
  <span class="orbit">{@render button()}</span>
  {#if found}<b class="balloon loose">{cat.says}</b>{/if}
{:else}
  {@render button()}
{/if}

<style>
  .cat {
    position: absolute;
    z-index: 4;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }

  .cat:disabled {
    cursor: default;
  }

  /* At least 44 px to tap, however small she is drawn. */
  .cat::before {
    content: '';
    position: absolute;
    inset: min(0px, calc(50% - 22px));
  }

  .pose {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }

  .balloon {
    position: absolute;
    left: 60%;
    bottom: calc(100% + 4px);
    padding: 4px 10px;
    border-radius: 9px;
    background: var(--paper);
    color: var(--night);
    font: 700 14px/1.3 var(--text);
    white-space: nowrap;
    /* It stays up, sometimes over a button, so taps go through it. */
    pointer-events: none;
  }

  .left .balloon {
    left: auto;
    right: 60%;
  }

  .orbit {
    position: absolute;
    z-index: 2;
    pointer-events: none;
  }

  .orbit .cat {
    pointer-events: auto;
  }

  .loose {
    z-index: 5;
    left: auto;
    bottom: auto;
  }
</style>
