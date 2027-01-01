<script lang="ts">
  import logo from '$brand/logo-small-on-ember.svg';
  import { site } from '../../config';
  import { copy } from '../../content/en';
  import Cat from '../Cat.svelte';
  import Section from '../Section.svelte';
  import StartScene from './StartScene.svelte';

  interface Props {
    line: string;
    /** The line as it is shown: a hint takes the place of an empty one. */
    shown: string;
  }

  let { line = $bindable(), shown }: Props = $props();
</script>

<Section
  id="start"
  ground="linear-gradient(#ff7a45 20%, #ffa566 78%)"
  ink="var(--night)"
  light
  stroke="var(--night)"
>
  <nav class="top above" aria-label={copy.topNav}>
    <a class="brand" href="#start">
      <img src={logo} alt={copy.brand} width="178" height="32" />
    </a>
    <div class="actions">
      <a class="sign-in" href={site.app.login}>{copy.signIn}</a>
      <a class="button open" href={site.app.register}>{copy.cta}</a>
    </div>
  </nav>

  <div class="intro above">
    <h1>{copy.start.title}</h1>
    <div class="pair">
      <p class="text">{copy.start.text}</p>
      <div class="typed">
        <label for="line">{copy.start.lineLabel}</label>
        <div class="row">
          <input id="line" type="text" maxlength="70" autocomplete="off" bind:value={line} />
          <span class="go">
            <a class="button" href={site.app.register}>{copy.cta}</a>
            <Cat section="start" pose="wave" side="left" />
          </span>
        </div>
      </div>
    </div>
  </div>

  <StartScene line={shown} />
</Section>

<style>
  :global(#start) {
    display: flex;
    flex-direction: column;
    min-height: 680px;
    padding-block: 0;
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 18px 0;
  }

  .brand {
    display: flex;
    align-items: center;
    min-height: 44px;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 22px;
  }

  .sign-in {
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    font-size: 16px;
    font-weight: 700;
    text-underline-offset: 4px;
  }

  .open {
    min-height: 44px;
    padding: 0 18px;
    font-size: 16px;
  }

  .intro {
    display: flex;
    flex-direction: column;
    gap: 24px;
    width: 100%;
    max-width: var(--column);
    margin: 0 auto;
    padding-top: clamp(16px, 2vw, 28px);
  }

  h1 {
    font-size: clamp(38px, 6.3vw, 84px);
    line-height: 0.98;
  }

  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(380px, 100%), 1fr));
    gap: 22px 56px;
    align-items: end;
  }

  .text {
    max-width: 46ch;
    font-weight: 500;
  }

  .typed {
    display: flex;
    flex-direction: column;
    gap: 8px;
    container-type: inline-size;
  }

  label {
    font-size: 16px;
    font-weight: 700;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  input {
    flex: 1 1 240px;
    min-height: 52px;
    padding: 0 16px;
    border: 2px solid var(--night);
    border-radius: 4px;
    background: var(--peach);
    color: var(--night);
    font: 500 17px/1 var(--text);
  }

  .go {
    position: relative;
    display: inline-flex;
  }

  .go .button {
    width: 100%;
  }

  .go > :global(.cat) {
    color: var(--night);
    right: 14px;
    bottom: calc(100% - 3px);
    width: 46px;
    transition: transform 0.15s;
  }

  /* She goes up with the button she sits on. */
  .go:has(.button:hover) > :global(.cat) {
    transform: translateY(-2px);
  }

  /* Beside her, not above. */
  .go :global(.balloon) {
    left: auto;
    right: calc(100% + 9px);
    bottom: 40%;
  }

  /* When the button wraps below the input, the cat needs room on top of it. */
  @container (max-width: 450px) {
    .row {
      row-gap: 54px;
    }
  }

  @media (max-width: 820px) {
    .open {
      display: none;
    }
  }
</style>
