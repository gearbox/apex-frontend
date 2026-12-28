<!--
  The same song on a laptop and on a phone. The line draws around both; the playhead follows the
  section's progress.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { copy } from '../../content/en';
  import { usePage } from '../../page/context';
  import type { Frame } from '../../page/pageClock';
  import Cat from '../Cat.svelte';

  const { clock } = usePage();
  let head: SVGRectElement;

  function frame(now: Frame) {
    head.setAttribute('x', `${140 + 210 * clock.progress(now, 'anywhere')}`);
  }

  onMount(() => clock.add({ frame }));
</script>

<div class="devices" data-slot>
  <svg viewBox="0 0 500 400" role="img" aria-label={copy.anywhere.picture}>
    <path d="M75 64H395Q410 64 410 80V336H60V80Q60 64 75 64Z" fill="#0F1117" />
    <path d="M10 336H360V352H10Z" fill="#DDD5C8" />
    <path d="M75 64H122V336H60V80Q60 64 75 64Z" fill="#1D212C" />
    <rect x="74" y="84" width="34" height="8" rx="2" fill="#FF7A45" />
    <path d="M74 112h30v6h-30zM74 132h36v6h-36zM74 152h26v6h-26zM74 172h32v6h-32z" fill="#5A6070" />
    <text class="song" x="140" y="102" font-size="21" fill="#ECE7DD">{copy.release.coverTitle}</text
    >
    <rect x="140" y="124" width="48" height="26" fill="#6B1D1F" />
    <rect x="191" y="124" width="74" height="26" fill="#F5B94A" />
    <rect x="268" y="124" width="86" height="26" fill="#FF7A45" />
    <path
      d="M140 192l4-14 4 28 4-40 4 52 4-34 4 18 4-30 4 44 4-52 4 60 4-44 4 26 4-34 4 48 4-60 4 66 4-50 4 30 4-40 4 54 4-66 4 70 4-52 4 34 4-46 4 58 4-62 4 60 4-44 4 26 4-34 4 40 4-46 4 36 4-22 4 14 4-20 4 26 4-30 4 20 4-12 4 8"
      fill="none"
      stroke="#FF7A45"
      stroke-width="2.5"
    />
    <path d="M140 250h120v9H140zM140 272h150v9H140zM140 294h96v9h-96z" fill="#3A4050" />
    <path d="M140 250h70v9h-70z" fill="#ECE7DD" />
    <rect x="226" y="116" width="3" height="120" fill="#FFF3DC" bind:this={head} />
    <rect x="360" y="152" width="110" height="224" rx="13" fill="#161922" />
    <rect x="374" y="170" width="82" height="82" fill="#FF7A45" />
    <path
      d="M415 208C408 188 386 188 387 203C388 213 403 214 415 211C427 214 442 213 443 203C444 188 422 188 415 208Z"
      fill="#5E1A18"
    />
    <path
      d="M415 210C404 213 397 221 403 228C409 232 414 221 415 213C416 221 421 232 427 228C433 221 426 213 415 210Z"
      fill="#8E2F1C"
    />
    <text class="song" x="374" y="276" font-size="11.5" fill="#ECE7DD"
      >{copy.release.coverTitle}</text
    >
    <path d="M374 290h70v6h-70zM374 303h52v6h-52z" fill="#5A6070" />
    <circle cx="415" cy="342" r="18" fill="#FF7A45" />
    <path d="M410 333L424 342L410 351Z" fill="#0F1117" />
  </svg>
  <Cat section="anywhere" pose="sleep" />
</div>

<style>
  .devices {
    position: relative;
    width: 100%;
    aspect-ratio: 5 / 4;
  }

  svg[role='img'] {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .song {
    font-family: var(--display);
    font-weight: 800;
  }

  .devices > :global(.cat) {
    color: var(--ember);
    left: 24%;
    top: 70.5%;
    width: 27%;
  }
</style>
