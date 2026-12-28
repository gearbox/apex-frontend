<!--
  The toy sequencer. This section owns what the visitor did (`MixState`); the sequencer draws it and
  the player is told what to play.
-->
<script lang="ts">
  import { copy } from '../../content/en';
  import {
    catMix,
    mixOf,
    REQUEST_IDS,
    REQUESTS,
    toggleBlock,
    toggleRequest,
    UNTOUCHED,
    type MixState,
    type PartId,
    type RequestId,
    type TrackId,
  } from '../../mix/arrangement';
  import { usePage } from '../../page/context';
  import { TRACK_COLOURS } from '../mix/colours';
  import Flight from '../mix/Flight.svelte';
  import Sequencer from '../mix/Sequencer.svelte';
  import Section from '../Section.svelte';

  const { player } = usePage();
  const { requests, cat, reset, replies, tracks, partNames } = copy.mix;

  let chosen = $state.raw<MixState>(UNTOUCHED);
  let reply = $state<string>(replies.idle);
  const mix = $derived(mixOf(chosen));

  let sequencer: Sequencer;
  let flight: Flight;

  function change(next: MixState, from: PartId | undefined, said: string) {
    chosen = next;
    player.setMix(mixOf(next), from);
    reply = said;
  }

  /** Call inside the click. */
  function play() {
    if (player.status === 'idle') void player.toggle();
  }

  function ask(id: RequestId, button: Element) {
    play();
    flight.finish();
    sequencer.reveal();
    const { track, part } = REQUESTS[id];
    flight.launch(button, sequencer.target(track, part), TRACK_COLOURS[track], () => {
      const undone = chosen.requests.includes(id);
      change(toggleRequest(chosen, id), part, undone ? replies.undone : requests[id].reply);
    });
  }

  function tap(track: TrackId, part: PartId) {
    play();
    // First the request that was made first: landing later, it would undo this tap.
    flight.finish();
    const next = toggleBlock(chosen, track, part);
    const on = mixOf(next).levels[track][part] > 0;
    change(next, part, replies.block(tracks[track], on, partNames[part]));
  }

  function letTheCat() {
    flight.drop();
    play();
    player.meow();
    change(catMix(), 'chorus', cat.reply);
  }

  function startOver() {
    flight.drop();
    change(UNTOUCHED, 'intro', reset.reply);
  }
</script>

<Section id="mix" ground="var(--night)" ink="var(--bone)" stroke="var(--ember)">
  <div class="body above">
    <div class="intro">
      <div class="stack heading">
        <span class="soon">{copy.mix.badge}</span>
        <h2 class="title">{copy.mix.title}</h2>
      </div>
      <p class="text">{copy.mix.text}</p>
    </div>
    <div class="desk">
      <div class="asks">
        <p class="reply" aria-live="polite">{reply}</p>
        <div class="list">
          {#each REQUEST_IDS as id (id)}
            <button
              type="button"
              class="choice"
              aria-pressed={chosen.requests.includes(id)}
              style:--track={TRACK_COLOURS[REQUESTS[id].track]}
              onclick={(event) => ask(id, event.currentTarget)}
            >
              {requests[id].ask}
            </button>
          {/each}
          <button type="button" class="choice" onclick={letTheCat}>{cat.ask}</button>
          <button type="button" class="choice reset" onclick={startOver}>{reset.ask}</button>
        </div>
      </div>
      <Sequencer {mix} onblock={tap} bind:this={sequencer} />
    </div>
    <div class="today">
      <h3>{copy.mix.todayTitle}</h3>
      <p>{copy.mix.today}</p>
    </div>
  </div>
  <Flight bind:this={flight} />
</Section>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 26px;
    max-width: var(--column);
    margin: 0 auto;
  }

  .intro {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(400px, 100%), 1fr));
    gap: 20px 72px;
    align-items: end;
  }

  .heading {
    gap: 18px;
  }

  .soon {
    background: var(--lamp);
  }

  .text {
    max-width: 50ch;
  }

  .desk {
    display: grid;
    grid-template-columns: 290px minmax(0, 1fr);
    gap: 40px 84px;
    align-items: start;
    padding-top: 52px;
  }

  .asks {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .reply {
    display: flex;
    align-items: flex-end;
    min-height: 2.5em;
    margin-top: -6px;
    color: #ffc79a;
    font: 700 clamp(18px, 1.7vw, 22px) / 1.25 var(--display);
    letter-spacing: -0.01em;
  }

  .list {
    display: grid;
    gap: 8px;
  }

  .list .choice {
    border-color: #5a6070;
    background: var(--night);
  }

  .list .choice:hover {
    border-color: var(--ember);
  }

  .list .choice[aria-pressed='true'] {
    border-color: var(--track);
    background: var(--track);
  }

  .list .choice.reset {
    border-color: transparent;
    text-decoration: underline;
    text-underline-offset: 4px;
  }

  .today {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px 14px;
    padding-top: 14px;
  }

  .today p {
    max-width: 62ch;
    color: #c9c4ba;
  }

  /* Stacked: the requests in two columns, so that the list and the box fit on one phone screen. */
  @media (max-width: 999px) {
    .desk {
      grid-template-columns: minmax(0, 1fr);
      /* Room for the cat on the box, clear of the last row of requests. */
      gap: 52px;
      padding-top: 0;
    }

    .reply {
      min-height: 1.3em;
      margin: 0;
    }

    .list {
      grid-template-columns: 1fr 1fr;
    }

    .list .choice {
      padding: 7px 11px;
      font-size: 15px;
      line-height: 1.2;
    }
  }
</style>
