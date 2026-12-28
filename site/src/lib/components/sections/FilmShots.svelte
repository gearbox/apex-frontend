<!-- Four shots of a video that doesn't exist yet. They light up one after another. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { copy } from '../../content/en';
  import { usePage } from '../../page/context';
  import type { Frame } from '../../page/pageClock';
  import Cat from '../Cat.svelte';

  const { clock } = usePage();
  const [wide, closeUp, insert, overhead] = copy.film.shots;

  /** The shot that is lit, or 4 for all of them, as without JavaScript. */
  let current = $state(4);

  function frame(now: Frame) {
    const done = clock.progress(now, 'film');
    const next = done >= 1 ? 4 : Math.min(3, Math.floor(((done - 0.25) / 0.6) * 4));
    if (next !== current) current = next;
  }

  const lit = (shot: number) => current === 4 || current === shot;

  onMount(() => clock.add({ frame }));
</script>

<div class="shots" data-slot>
  <div class="shot above" class:on={lit(0)}>
    <svg viewBox="0 0 320 180" role="img" aria-label={wide}>
      <rect width="320" height="180" fill="#1B2740" />
      <circle cx="252" cy="42" r="19" fill="#C9DCF2" />
      <path d="M0 112V70H40V88H78V58H120V96H168V74H210V100H262V80H320V180H0Z" fill="#121A2C" />
      <path d="M0 148H320V180H0Z" fill="#0A0E18" />
      <g class="tram-bob"><use href="#tram" x="72" y="86" width="150" height="64" /></g>
      <path d="M218 134L320 142V154H220Z" fill="#F5B94A" opacity="0.35" />
    </svg>
  </div>

  <div class="shot above" class:on={lit(1)}>
    <svg viewBox="0 0 320 180" role="img" aria-label={closeUp}>
      <rect width="320" height="180" fill="#8E2F1C" />
      <g class="pan">
        <circle cx="60" cy="70" r="24" fill="#FF7A45" />
        <circle cx="220" cy="100" r="30" fill="#F5B94A" />
        <circle cx="380" cy="70" r="24" fill="#FF7A45" />
      </g>
      <path
        d="M92 180Q96 148 132 140L134 118Q108 104 110 70Q114 30 158 26Q196 26 202 58L200 70L214 92L203 97L205 107L199 111L201 119Q198 130 172 126L172 142Q206 150 214 180Z"
        fill="#0F1117"
      />
      <path d="M126 78Q122 18 170 26" fill="none" stroke="#C9DCF2" stroke-width="6" />
      <rect x="118" y="70" width="17" height="28" rx="7" fill="#C9DCF2" />
      <path
        d="M30 20l-6 26M88 8l-5 22M250 24l-7 30M296 60l-6 26M268 120l-6 26M46 120l-6 26"
        stroke="#C9DCF2"
        stroke-width="2.5"
        stroke-linecap="round"
      />
    </svg>
  </div>

  <div class="shot above" class:on={lit(2)}>
    <svg viewBox="0 0 320 180" role="img" aria-label={insert}>
      <rect width="320" height="180" fill="#F5B94A" />
      <circle cx="160" cy="44" r="112" fill="#FFD48A" />
      <path d="M108 0H212L196 34H124Z" fill="#0F1117" />
      <rect x="128" y="34" width="64" height="12" fill="#FFF3DC" />
      <g transform="translate(168 118) rotate(14)">
        <g class="flap" fill="#6B1D1F">
          <path
            d="M0 -4C-14 -34 -52 -34 -50 -12C-49 2 -24 8 0 4C24 8 49 2 50 -12C52 -34 14 -34 0 -4Z"
          />
          <path d="M0 2C-22 6 -36 20 -26 32C-16 40 -4 22 0 8C4 22 16 40 26 32C36 20 22 6 0 2Z" />
        </g>
        <rect x="-4" y="-14" width="8" height="34" rx="4" fill="#0F1117" />
      </g>
    </svg>
    <Cat section="film" pose="reach" />
  </div>

  <div class="shot above" class:on={lit(3)}>
    <svg viewBox="0 0 320 180" role="img" aria-label={overhead}>
      <rect width="320" height="180" fill="#C9DCF2" />
      <rect y="0" width="320" height="58" fill="#FFC79A" />
      <circle cx="206" cy="58" r="26" fill="#FF7A45" />
      <rect y="58" width="320" height="122" fill="#33415E" />
      <path
        d="M60 180C96 120 150 96 200 58M150 180C160 130 178 96 206 58"
        fill="none"
        stroke="#C9DCF2"
        stroke-width="4"
      />
      <path
        d="M84 156L148 164M108 130L156 138M136 106L170 112M162 86L184 90"
        stroke="#0F1117"
        stroke-width="5"
      />
    </svg>
  </div>
</div>

<style>
  .shots {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
    max-width: var(--column);
    margin: 56px auto 52px;
  }

  .shot {
    overflow: hidden;
    border-radius: 3px;
    background: var(--night);
    transition: transform 0.4s;
  }

  .shot.on {
    transform: translateY(-8px);
  }

  svg[role='img'] {
    display: block;
    width: 100%;
    opacity: 0.5;
    transition: opacity 0.4s;
  }

  .shot.on svg[role='img'] {
    opacity: 1;
  }

  .shot > :global(.cat) {
    color: var(--night);
    left: 18%;
    bottom: -6%;
    width: 15%;
  }

  .pan {
    animation: pan 4s linear infinite;
  }

  .flap {
    animation: flap 0.5s ease-in-out infinite;
    transform-box: fill-box;
    transform-origin: center;
  }

  @keyframes pan {
    to {
      transform: translateX(-160px);
    }
  }

  @keyframes flap {
    50% {
      transform: scaleX(0.55);
    }
  }

  @media (max-width: 820px) {
    .shots {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
