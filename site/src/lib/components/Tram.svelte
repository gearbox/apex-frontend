<!-- The tram, drawn once. Use it with `<use href="#tram">` inside a 560×240 box. -->
<script lang="ts">
  import { copy } from '../content/en';

  const WHEELS = [112, 186, 374, 448];
</script>

<svg class="defs" width="0" height="0" aria-hidden="true">
  <symbol id="tram" viewBox="0 0 560 240">
    <path d="M70 34Q80 15 102 15H458Q480 15 490 34Z" fill="#2A2F3C" />
    <path
      d="M12 62Q14 32 46 32H514Q544 32 546 62L552 190Q552 208 534 208H26Q8 208 8 190Z"
      fill="#0F1117"
    />
    <path d="M10 154H550L552 190Q552 208 534 208H26Q8 208 8 190Z" fill="#6B1D1F" />
    <rect x="9" y="148" width="542" height="9" fill="#ECE7DD" />
    <g fill="#F5B94A">
      <path d="M28 72Q30 60 42 60H98V136H26Z" />
      <rect x="108" y="60" width="82" height="76" />
      <rect x="262" y="60" width="82" height="76" />
      <rect x="354" y="60" width="82" height="76" />
      <path d="M462 60H514Q526 60 528 72L532 136H462Z" />
    </g>
    <g fill="#FFD48A">
      <path d="M108 60H142L118 136H108Z" />
      <path d="M354 60H384L362 136H354Z" />
    </g>
    <rect x="200" y="58" width="52" height="138" rx="3" fill="#2A2F3C" />
    <rect x="206" y="64" width="18" height="88" fill="#F5B94A" />
    <rect x="228" y="64" width="18" height="88" fill="#F5B94A" />
    <path
      d="M276 136Q278 113 293 110Q287 104 287 95Q287 82 300 82Q313 82 313 95Q313 105 307 110Q325 113 327 136Z"
      fill="#6B1D1F"
    />
    <path d="M286 97Q285 79 300 78Q315 79 314 97" fill="none" stroke="#0F1117" stroke-width="4" />
    <rect x="282" y="92" width="7" height="12" rx="3" fill="#0F1117" />
    <rect x="311" y="92" width="7" height="12" rx="3" fill="#0F1117" />
    <rect x="352" y="37" width="88" height="19" rx="2" fill="#2A2F3C" />
    <text class="sign" x="396" y="52" text-anchor="middle" fill="#FFA566">{copy.tramSign}</text>
    <circle cx="533" cy="176" r="9" fill="#FFF3DC" />
    <rect x="84" y="204" width="130" height="14" fill="#0F1117" />
    <rect x="346" y="204" width="130" height="14" fill="#0F1117" />
    <g fill="#0F1117" stroke="#A9A49A" stroke-width="3">
      {#each WHEELS as x (x)}
        <g class="tram-wheel">
          <circle cx={x} cy="219" r="18" />
          <path d="M{x} 206V232M{x - 13} 219H{x + 13}" />
        </g>
      {/each}
    </g>
  </symbol>
</svg>

<style>
  .defs {
    position: absolute;
  }

  .sign {
    font: 700 15px var(--text);
  }

  /* `<use>` clones these out of reach of scoped styles. */
  :global(.tram-wheel) {
    animation: tram-wheel 3s linear infinite;
    transform-box: fill-box;
    transform-origin: center;
  }

  /* On whatever holds the tram, to make it ride. */
  :global(.tram-bob) {
    animation: tram-bob 1.1s ease-in-out infinite;
  }

  @keyframes -global-tram-wheel {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes -global-tram-bob {
    50% {
      transform: translateY(-3px);
    }
  }
</style>
