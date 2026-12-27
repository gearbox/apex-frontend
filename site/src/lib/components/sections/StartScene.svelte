<!--
  The first screen's drawing: a town, the overhead wire with the visitor's line riding on it, and
  the tram, which drives off to the right as the scene leaves the screen. The wire follows the music.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { usePage } from '../../page/context';
  import type { Frame } from '../../page/pageClock';

  let { line }: { line: string } = $props();

  const { clock, player } = usePage();

  /** The words are repeated often enough to fill the wire. */
  const reps = $derived(Math.max(5, Math.ceil(3400 / (line.length * 20 + 60))));
  const gap = '\u2003\u2003\u2003';
  const ride = $derived(Array(reps).fill(line).join(gap) + gap);

  const WIRE_STARTS = -260;
  const POLE_X = 620;

  let scene: SVGSVGElement;
  let wire: SVGPathElement;
  let pole: SVGPathElement;
  let tram: SVGGElement;
  let words: SVGTextElement;
  let along: SVGTextPathElement;

  let top = 0;
  let height = 0;
  /** Length of one repeat of the words. */
  let unit = 0;

  function measureWords() {
    unit = words.getComputedTextLength() / reps;
  }

  function measure() {
    const box = scene.getBoundingClientRect();
    top = box.top + window.scrollY;
    height = box.height;
    measureWords();
  }

  function frame({ now, view, calm }: Frame) {
    if (view.scrollTop > top + height) return;
    const time = calm ? 0 : now / 1000;
    const bins = player.bins();
    const level = bins ? (bins[1]! + bins[2]! + bins[4]!) / 765 : 0;
    const swing = 5 + level * 26;
    const wireY = (x: number) =>
      170 + 14 * Math.sin((x / 1440) * Math.PI * 2 + 0.6) + swing * Math.sin(x / 150 + time * 2.1);

    const screen = view.height * 0.2;
    const gone = Math.min(1, Math.max(0, (screen - (top - view.scrollTop)) / (height + screen)));
    const drive = calm ? 0 : gone * 1300;

    let d = '';
    for (let i = 0; i < 34; i++) {
      const x = WIRE_STARTS + i * 60;
      d += `${i ? 'L' : 'M'}${x} ${wireY(x).toFixed(1)}`;
    }
    wire.setAttribute('d', d);
    pole.setAttribute('d', `M700 292L${POLE_X} ${wireY(POLE_X + drive).toFixed(1)}`);
    tram.setAttribute('transform', `translate(${drive} 0)`);
    along.setAttribute('startOffset', `${calm || !unit ? 380 : -((time * 46) % unit)}`);
  }

  $effect(() => {
    // New words have a new length.
    if (ride) measureWords();
  });

  onMount(() => clock.add({ measure, frame }));
</script>

<svg
  class="scene"
  viewBox="-200 104 1840 436"
  preserveAspectRatio="xMidYMax slice"
  aria-hidden="true"
  bind:this={scene}
>
  <circle cx="1010" cy="330" r="185" fill="#FFD08A" />
  <g id="town">
    <path
      d="M0 372H58V336L104 308L150 336V352H214V318H262V296H276V318H318V356L366 326L414 356V340H470V312H540V360H610L652 330L694 360V324H770V346H842L880 316L918 346V300H932V346H1000V322H1062V356L1108 328L1154 356V336H1230V306H1290V344L1336 316L1382 344V360H1440V540H0Z"
      fill="#EF6A36"
    />
    <path
      d="M0 438L44 408L88 438V398H168V426H214L262 390L310 426V380H326V426H396V404H470V436L520 404L570 436V414H664V392H728V430L780 396L832 430V410H930V436L974 406L1018 436V388H1092V420H1160L1204 390L1248 420V376H1264V420H1330V402H1398V436H1440V540H0Z"
      fill="#A83A1C"
    />
    <path
      d="M112 414h12v14h-12zM136 414h12v14h-12zM420 420h12v12h-12zM684 408h12v14h-12zM706 408h12v14h-12zM1044 404h12v14h-12zM1066 404h12v14h-12zM1352 418h12v12h-12z"
      fill="#FFC27A"
    />
  </g>
  <use href="#town" x="-1438" />
  <use href="#town" x="1438" />
  <rect x="-400" y="508" width="2240" height="40" fill="#0F1117" />
  <path d="M-400 512H1840" stroke="#FF7A45" stroke-width="3" />
  <g fill="#0F1117">
    <rect x="196" y="176" width="9" height="336" />
    <rect x="160" y="200" width="81" height="7" />
    <rect x="1262" y="160" width="9" height="352" />
    <rect x="1226" y="190" width="81" height="7" />
  </g>
  <g bind:this={tram}>
    <path d="M978 440L2300 500V512H984Z" fill="#FFE9C4" opacity="0.5" />
    <path
      d="M700 292L620 178"
      stroke="#0F1117"
      stroke-width="6"
      stroke-linecap="round"
      bind:this={pole}
    />
    <g class="tram-bob"><use href="#tram" x="430" y="272" width="560" height="240" /></g>
  </g>
  <path
    id="wire"
    d="M-260 160Q330 198 720 170T1700 162"
    fill="none"
    stroke="#0F1117"
    stroke-width="4"
    bind:this={wire}
  />
  <!-- Where the page's line leaves the wire. -->
  <circle data-wire-anchor cx="720" cy="170" r="1" fill="none" />
  <text class="ride" dy="-13" fill="#0F1117" bind:this={words}>
    <textPath href="#wire" startOffset="380" bind:this={along}>{ride}</textPath>
  </text>
</svg>

<style>
  .scene {
    display: block;
    flex: 1 0 auto;
    width: calc(100% + 2 * var(--gutter));
    height: max(300px, 23.8vw);
    margin: 14px calc(-1 * var(--gutter)) 0;
  }

  .ride {
    font: 800 38px var(--display);
  }
</style>
