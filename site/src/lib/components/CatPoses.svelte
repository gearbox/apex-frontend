<!--
  The cat's seven poses, drawn once. A cat takes her outline from `currentColor`. `head` is also
  exported, for the one cat that only looks out of a window.
-->
<script module lang="ts">
  /** Each pose's drawing box, width and height. */
  export const POSES = {
    sit: '0 0 80 96',
    wave: '0 0 80 96',
    walk: '0 0 124 88',
    play: '0 0 130 84',
    reach: '0 0 80 130',
    sleep: '0 0 124 62',
    curl: '0 0 100 100',
  } as const;
  export type Pose = keyof typeof POSES;
  export { head };
</script>

<!-- A leg or a tail: the outline first, then the fur on top. -->
{#snippet limb(d: string, fur: number)}
  <path {d} fill="none" stroke="currentColor" stroke-width={fur + 5} stroke-linecap="round" />
  <path {d} fill="none" stroke="#0F1117" stroke-width={fur} stroke-linecap="round" />
{/snippet}

{#snippet body(d: string)}
  <path {d} fill="#0F1117" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" />
{/snippet}

{#snippet head(x: number, y: number, turn = 0, asleep = false, scale = 1)}
  <g transform="translate({x} {y}) rotate({turn}) scale({scale})">
    {@render body('M-15 2L-16 -20L-5 -13Q0 -15 5 -13L16 -20L15 2Q14 16 0 16Q-14 16 -15 2Z')}
    {#if asleep}
      <path
        d="M-10 1q4 4 7 0M3 1q4 4 7 0"
        fill="none"
        stroke="#F5B94A"
        stroke-width="2.4"
        stroke-linecap="round"
      />
    {:else}
      <g class="cat-blink" fill="#F5B94A">
        <ellipse cx="-6" cy="0" rx="3.4" ry="4" />
        <ellipse cx="6" cy="0" rx="3.4" ry="4" />
      </g>
    {/if}
  </g>
{/snippet}

{#snippet sitting()}
  {@render limb('M58 88Q84 84 74 58Q70 48 77 42', 7)}
  {@render body('M15 94Q10 58 27 46H52Q70 60 64 94Z')}
  {@render head(39, 32)}
{/snippet}

<svg class="defs" width="0" height="0" aria-hidden="true">
  <symbol id="cat-sit" viewBox={POSES.sit} overflow="visible">
    {@render sitting()}
  </symbol>

  <symbol id="cat-wave" viewBox={POSES.wave} overflow="visible">
    {@render sitting()}
    <g class="cat-wave">{@render limb('M24 60Q10 52 7 33', 9)}</g>
  </symbol>

  <symbol id="cat-walk" viewBox={POSES.walk} overflow="visible">
    <g class="cat-tail">{@render limb('M24 40Q4 36 8 16Q9 9 16 8', 7)}</g>
    <g class="cat-leg-far">{@render limb('M44 52L48 82M84 52L80 82', 8)}</g>
    <g class="cat-leg-near">{@render limb('M30 52L25 82M94 50L99 82', 8)}</g>
    {@render body('M20 46Q20 28 42 28H80Q98 28 98 44Q96 60 78 59L40 60Q22 60 20 46Z')}
    {@render head(102, 28)}
  </symbol>

  <symbol id="cat-play" viewBox={POSES.play} overflow="visible">
    <g class="cat-tail">{@render limb('M24 36Q4 30 12 8', 7)}</g>
    {@render limb('M34 56L30 78M50 58L50 79', 9)}
    {@render body('M20 44Q22 18 48 18Q72 20 92 42Q100 58 88 66Q76 68 66 64H42Q20 64 20 44Z')}
    {@render limb('M84 58L112 62', 9)}
    <g class="cat-paw">{@render limb('M88 50L116 38', 9)}</g>
    {@render head(92, 34)}
  </symbol>

  <symbol id="cat-reach" viewBox={POSES.reach} overflow="visible">
    <g class="cat-tail">{@render limb('M30 114Q8 118 6 96', 7)}</g>
    <g class="cat-paw">{@render limb('M30 64L20 16', 9)}</g>
    {@render limb('M50 64L58 24', 9)}
    {@render body('M24 124Q16 92 26 66Q32 54 42 54Q54 56 56 72Q60 100 56 124Z')}
    {@render head(40, 46, -8)}
  </symbol>

  <symbol id="cat-sleep" viewBox={POSES.sleep} overflow="visible">
    <g class="cat-breathe">
      {@render body('M8 48Q8 14 50 12Q104 10 112 42Q114 58 98 58H18Q8 58 8 48Z')}
    </g>
    {@render limb('M108 50Q104 58 82 57H56', 7)}
    {@render head(28, 42, 0, true)}
  </symbol>

  <symbol id="cat-curl" viewBox={POSES.curl} overflow="visible">
    {@render body('M50 8A42 42 0 1 1 49 8Z')}
    {@render limb('M86 60Q80 88 46 86', 8)}
    {@render head(58, 54, 24, true)}
  </symbol>
</svg>

<style>
  .defs {
    position: absolute;
  }

  /* `<use>` clones these out of reach of scoped styles. */
  :global(.cat-wave) {
    animation: cat-wave 3s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: 90% 100%;
  }

  :global(.cat-peek) {
    animation: cat-peek 7s ease-in-out infinite;
  }

  :global(.cat-leg-near),
  :global(.cat-leg-far) {
    animation: cat-leg-near 0.8s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: 50% 0;
  }

  :global(.cat-leg-far) {
    animation-name: cat-leg-far;
  }

  :global(.cat-tail) {
    animation: cat-tail 2.4s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: 100% 100%;
  }

  :global(.cat-paw) {
    animation: cat-paw 1.3s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: 20% 100%;
  }

  :global(.cat-breathe) {
    animation: cat-breathe 3.4s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: 50% 100%;
  }

  :global(.cat-blink) {
    animation: cat-blink 5s infinite;
    transform-box: fill-box;
    transform-origin: center;
  }

  @keyframes -global-cat-wave {
    0%,
    40%,
    100% {
      transform: rotate(0);
    }
    8%,
    24% {
      transform: rotate(-24deg);
    }
    16%,
    32% {
      transform: rotate(14deg);
    }
  }

  @keyframes -global-cat-peek {
    0%,
    62%,
    100% {
      transform: translateY(0);
    }
    70%,
    80% {
      transform: translateY(24px);
    }
  }

  @keyframes -global-cat-leg-near {
    50% {
      transform: rotate(16deg);
    }
  }

  @keyframes -global-cat-leg-far {
    50% {
      transform: rotate(-16deg);
    }
  }

  @keyframes -global-cat-tail {
    50% {
      transform: rotate(12deg);
    }
  }

  @keyframes -global-cat-paw {
    50% {
      transform: rotate(-20deg);
    }
  }

  @keyframes -global-cat-breathe {
    50% {
      transform: scaleY(1.05);
    }
  }

  @keyframes -global-cat-blink {
    0%,
    93%,
    100% {
      transform: scaleY(1);
    }
    96% {
      transform: scaleY(0.1);
    }
  }
</style>
