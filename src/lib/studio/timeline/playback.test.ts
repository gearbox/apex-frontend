import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimelinePlayback } from './playback.svelte';

function makeAudioElement() {
  const element = document.createElement('audio');
  Object.defineProperty(element, 'play', {
    configurable: true,
    value: vi.fn(() => Promise.resolve()),
  });
  Object.defineProperty(element, 'pause', { configurable: true, value: vi.fn() });
  return element;
}

describe('TimelinePlayback', () => {
  afterEach(() => vi.restoreAllMocks());

  it('clamps seeks and tracks native time updates', () => {
    const player = new TimelinePlayback(10_000);
    const audio = makeAudioElement();
    player.attach(audio);
    player.seek(-20);
    expect(player.currentMs).toBe(0);
    player.seek(20_000);
    expect(player.currentMs).toBe(10_000);
    audio.currentTime = 2.25;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(player.currentMs).toBe(2250);
    player.destroy();
  });

  it('lets only one timeline player own audio focus', async () => {
    const first = new TimelinePlayback(10_000);
    const second = new TimelinePlayback(10_000);
    const firstAudio = makeAudioElement();
    const secondAudio = makeAudioElement();
    first.attach(firstAudio);
    second.attach(secondAudio);
    first.play();
    await Promise.resolve();
    second.play();
    await Promise.resolve();
    expect(firstAudio.pause).toHaveBeenCalled();
    expect(second.paused).toBe(false);
    first.destroy();
    second.destroy();
  });
});
