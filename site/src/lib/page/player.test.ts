import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from '../../routes/+page.svelte';
import type { PageAudio } from '../audio/pageAudio';
import { copy } from '../content/en';
import { mixOf, toggleRequest, UNTOUCHED } from '../mix/arrangement';
import { Player } from './player.svelte';

const songs = vi.hoisted(() => [] as { stop: ReturnType<typeof vi.fn> }[]);

vi.mock('../config', async () => {
  const { readSiteConfig } = await import('../siteConfig');
  return {
    site: readSiteConfig({
      PUBLIC_DEPLOY_ENV: 'staging',
      PUBLIC_APP_ORIGIN: 'https://staging.synthara.app',
    }),
  };
});

vi.mock('../audio/synthSong', () => ({
  SynthSong: class {
    start = vi.fn(async () => {});
    enter = vi.fn();
    setMix = vi.fn();
    stop = vi.fn();
    constructor() {
      songs.push(this);
    }
  },
}));

function fake(start: () => Promise<void> = async () => {}) {
  return {
    start: vi.fn(start),
    enter: vi.fn(),
    setMix: vi.fn(),
    position: vi.fn(() => 2.5),
    meow: vi.fn(),
    bins: vi.fn(() => new Uint8Array([1, 2, 3])),
    stop: vi.fn(),
  } satisfies PageAudio;
}

/** A `start` that the test settles by hand. */
function pending() {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { start: () => promise, resolve, reject };
}

const playerWith = (...audios: PageAudio[]) => {
  let next = 0;
  return new Player(() => audios[next++]!);
};

function hideTab(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

const tape = mixOf(toggleRequest(UNTOUCHED, 'oldTape'));

describe('Player', () => {
  it('creates the audio inside the call and starts with the section on screen', async () => {
    const audio = fake();
    const player = playerWith(audio);
    player.enter('lyrics');
    const started = player.toggle();
    // Before anything is awaited: the browser only allows this inside the click.
    expect(audio.start).toHaveBeenCalledWith('lyrics');
    expect(player.status).toBe('loading');
    await started;
    expect(player.status).toBe('playing');
    player.enter('song');
    expect(audio.enter).toHaveBeenLastCalledWith('song');
    expect(player.position()).toBe(2.5);
    expect(player.bins()).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('stops on the second press, and a late start starts nothing', async () => {
    const late = pending();
    const audio = fake(late.start);
    const player = playerWith(audio);
    const started = player.toggle();
    await player.toggle();
    expect(player.status).toBe('idle');
    late.resolve();
    await started;
    expect(player.status).toBe('idle');
    // Once for the press, once for whatever the late start set up.
    expect(audio.stop).toHaveBeenCalledTimes(2);
  });

  it('does not let a late failure stop the next song', async () => {
    const late = pending();
    const player = playerWith(fake(late.start), fake());
    const first = player.toggle();
    await player.toggle();
    await player.toggle();
    late.reject(new Error('closed'));
    await first;
    expect(player.status).toBe('playing');
  });

  it('goes back to idle when the browser refuses audio', async () => {
    const audio = fake(async () => {
      throw new Error('not allowed');
    });
    const player = playerWith(audio);
    await expect(player.toggle()).resolves.toBeUndefined();
    expect(player.status).toBe('idle');
    expect(audio.stop).toHaveBeenCalled();
  });

  it('goes back to idle when there is no AudioContext', async () => {
    const player = new Player(() => {
      throw new ReferenceError('AudioContext is not defined');
    });
    await expect(player.toggle()).resolves.toBeUndefined();
    expect(player.status).toBe('idle');
  });

  it('hands a mix set while silent to every new song', async () => {
    const first = fake();
    const second = fake();
    const player = playerWith(first, second);
    player.setMix(tape, 'verse');
    await player.toggle();
    expect(first.setMix).toHaveBeenCalledWith(tape);
    player.stop();
    await player.toggle();
    expect(second.setMix).toHaveBeenCalledWith(tape);
  });

  it('passes on a mix set while the song is starting', async () => {
    const late = pending();
    const audio = fake(late.start);
    const player = playerWith(audio);
    const started = player.toggle();
    player.setMix(tape, 'verse');
    expect(audio.setMix).toHaveBeenLastCalledWith(tape, 'verse');
    late.resolve();
    await started;
  });

  it('is silent while nothing plays', () => {
    const audio = fake();
    const player = playerWith(audio);
    player.meow();
    player.enter('mix');
    expect(audio.meow).not.toHaveBeenCalled();
    expect(player.position()).toBe(0);
    expect(player.bins()).toBeUndefined();
  });

  it('meows with the music on', async () => {
    const audio = fake();
    const player = playerWith(audio);
    await player.toggle();
    player.meow();
    expect(audio.meow).toHaveBeenCalledOnce();
  });
});

describe('on the page', () => {
  beforeEach(() => {
    songs.length = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    // Reduced motion: no frame loop to run in jsdom.
    vi.stubGlobal('matchMedia', () =>
      Object.assign(new EventTarget(), { matches: true, media: '' }),
    );
    // jsdom has no text layout.
    Object.assign(SVGElement.prototype, { getComputedTextLength: () => 0 });
  });

  afterEach(() => {
    cleanup();
    hideTab(false);
    vi.unstubAllGlobals();
  });

  const play = async () => {
    const button = screen.getAllByRole('button', { name: copy.play.idle }).at(-1)!;
    await fireEvent.click(button);
    await tick();
    return button;
  };

  it('stops when the tab is hidden, and the button shows Play again', async () => {
    render(Page);
    const button = await play();
    expect(button.textContent?.trim()).toBe(copy.play.playing);
    hideTab(true);
    await tick();
    expect(songs[0]!.stop).toHaveBeenCalled();
    expect(button.textContent?.trim()).toBe(copy.play.idle);
  });

  it('closes the audio when the page is destroyed', async () => {
    const { unmount } = render(Page);
    await play();
    expect(songs[0]!.stop).not.toHaveBeenCalled();
    unmount();
    expect(songs[0]!.stop).toHaveBeenCalled();
  });
});
