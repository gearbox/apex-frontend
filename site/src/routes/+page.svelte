<script lang="ts">
  import dmSans from '@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2?url';
  import syne from '@fontsource-variable/syne/files/syne-latin-wght-normal.woff2?url';
  import { onMount } from 'svelte';
  import Bar from '$lib/components/Bar.svelte';
  import CatPoses from '$lib/components/CatPoses.svelte';
  import Tram from '$lib/components/Tram.svelte';
  import Anywhere from '$lib/components/sections/Anywhere.svelte';
  import Artist from '$lib/components/sections/Artist.svelte';
  import Film from '$lib/components/sections/Film.svelte';
  import Footer from '$lib/components/sections/Footer.svelte';
  import Lyrics from '$lib/components/sections/Lyrics.svelte';
  import Mix from '$lib/components/sections/Mix.svelte';
  import Notes from '$lib/components/sections/Notes.svelte';
  import Open from '$lib/components/sections/Open.svelte';
  import Release from '$lib/components/sections/Release.svelte';
  import Song from '$lib/components/sections/Song.svelte';
  import Start from '$lib/components/sections/Start.svelte';
  import Why from '$lib/components/sections/Why.svelte';
  import { site } from '$lib/config';
  import { copy } from '$lib/content/en';
  import { createCats } from '$lib/page/cats.svelte';
  import { providePage } from '$lib/page/context';
  import { Clock } from '$lib/page/pageClock';
  import { Player } from '$lib/page/player.svelte';
  import type { SectionId } from '$lib/sections';

  const clock = new Clock();
  const player = new Player();
  providePage({ clock, player, cats: createCats() });

  const image = `${site.origin}/og.png`;

  let line = $state<string>(copy.start.line);
  const shown = $derived(line.trim() || copy.start.emptyLine);
  let picks = $state([0, 0, 0, 0]);
  const lines = $derived(copy.lyrics.lines.map((versions, i) => versions[picks[i]!]!));

  // Runs after every section has mounted and subscribed.
  onMount(() => {
    let active: SectionId | undefined;
    const unsubscribe = clock.add({
      frame(now) {
        if (now.active === active) return;
        active = now.active;
        player.enter(active);
      },
    });
    const stopClock = clock.start();
    const detach = player.attach();
    return () => {
      unsubscribe();
      stopClock();
      detach();
    };
  });
</script>

<svelte:head>
  <title>{copy.meta.title}</title>
  <meta name="description" content={copy.meta.description} />
  <link rel="canonical" href="{site.origin}/" />
  {#if !site.indexable}<meta name="robots" content="noindex" />{/if}

  <meta property="og:type" content="website" />
  <meta property="og:url" content="{site.origin}/" />
  <meta property="og:title" content={copy.meta.title} />
  <meta property="og:description" content={copy.meta.description} />
  <meta property="og:image" content={image} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={copy.meta.title} />
  <meta name="twitter:description" content={copy.meta.description} />
  <meta name="twitter:image" content={image} />

  <link rel="preload" href={dmSans} as="font" type="font/woff2" crossorigin="anonymous" />
  <link rel="preload" href={syne} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<Tram />
<CatPoses />

<main>
  <Start bind:line {shown} />
  <Why />
  <Artist />
  <Lyrics bind:picks {lines} />
  <Song {lines} />
  <Film />
  <Release />
  <Anywhere />
  <Notes />
  <Mix />
  <Open line={shown} />
</main>

<Footer />
<Bar />

<style>
  main {
    overflow-x: clip;
  }
</style>
