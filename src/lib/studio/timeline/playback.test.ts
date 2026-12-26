import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimelinePlayback } from './playback.svelte';

function makeAudioElement(options: { rejectPlay?: boolean } = {}) {
  const element = document.createElement('audio');
  let paused = true;
  Object.defineProperty(element, 'paused', {
    configurable: true,
    get: () => paused,
  });
  const play = vi.fn(() => {
    if (options.rejectPlay) return Promise.reject(new Error('play rejected'));
    paused = false;
    element.dispatchEvent(new Event('play'));
    element.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });
  const pause = vi.fn(() => {
    paused = true;
    element.dispatchEvent(new Event('pause'));
  });
  Object.defineProperty(element, 'play', { configurable: true, value: play });
  Object.defineProperty(element, 'pause', { configurable: true, value: pause });
  return {
    element,
    play,
    pause,
    setPaused(value: boolean) {
      paused = value;
    },
  };
}

function installFrameMocks() {
  let nextHandle = 0;
  const scheduled = new Map<number, FrameRequestCallback>();
  const request = vi.fn((callback: FrameRequestCallback) => {
    nextHandle += 1;
    scheduled.set(nextHandle, callback);
    return nextHandle;
  });
  const cancel = vi.fn((handle: number) => scheduled.delete(handle));
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  return { request, cancel, scheduled };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TimelinePlayback', () => {
  it('clamps seeks and tracks native time updates', () => {
    const player = new TimelinePlayback(10_000);
    const { element: audio } = makeAudioElement();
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

  it('reads the element position immediately and keeps the cached position during recovery', () => {
    const player = new TimelinePlayback(10_000);
    const { element } = makeAudioElement();
    player.attach(element);
    element.currentTime = 2.345;
    expect(player.positionMs()).toBe(2345);

    player.seek(4000);
    element.currentTime = 0;
    element.dispatchEvent(new Event('emptied'));
    expect(player.positionMs()).toBe(4000);
    player.destroy();
  });

  it('lets only one timeline player own audio focus', async () => {
    installFrameMocks();
    const first = new TimelinePlayback(10_000);
    const second = new TimelinePlayback(10_000);
    const firstAudio = makeAudioElement();
    const secondAudio = makeAudioElement();
    first.attach(firstAudio.element);
    second.attach(secondAudio.element);
    first.play();
    await Promise.resolve();
    second.play();
    await Promise.resolve();
    expect(firstAudio.pause).toHaveBeenCalled();
    expect(second.paused).toBe(false);
    first.destroy();
    second.destroy();
  });

  it('native pause stops the frame loop and releases focus', async () => {
    const frames = installFrameMocks();
    const first = new TimelinePlayback(10_000);
    const second = new TimelinePlayback(10_000);
    const firstAudio = makeAudioElement();
    const secondAudio = makeAudioElement();
    first.attach(firstAudio.element);
    second.attach(secondAudio.element);
    first.play();
    await Promise.resolve();
    expect(frames.request).toHaveBeenCalledTimes(1);

    firstAudio.setPaused(true);
    firstAudio.element.dispatchEvent(new Event('pause'));
    expect(first.paused).toBe(true);
    expect(frames.cancel).toHaveBeenCalled();

    second.play();
    await Promise.resolve();
    expect(firstAudio.pause).not.toHaveBeenCalled();
    first.destroy();
    second.destroy();
  });

  it('native play from media controls starts the loop and claims focus', async () => {
    const frames = installFrameMocks();
    const first = new TimelinePlayback(10_000);
    const second = new TimelinePlayback(10_000);
    const firstAudio = makeAudioElement();
    const secondAudio = makeAudioElement();
    first.attach(firstAudio.element);
    second.attach(secondAudio.element);

    firstAudio.setPaused(false);
    firstAudio.element.dispatchEvent(new Event('play'));
    expect(first.paused).toBe(false);
    expect(frames.request).toHaveBeenCalledTimes(1);

    second.play();
    await Promise.resolve();
    expect(firstAudio.pause).toHaveBeenCalled();
    first.destroy();
    second.destroy();
  });

  it('emptied after load reads paused from the element', () => {
    installFrameMocks();
    const player = new TimelinePlayback(10_000);
    const audio = makeAudioElement();
    player.attach(audio.element);
    player.play();
    player.seek(3000);
    audio.element.currentTime = 0;
    audio.setPaused(true);
    audio.element.dispatchEvent(new Event('emptied'));
    expect(player.currentMs).toBe(3000);
    expect(player.paused).toBe(true);
    player.destroy();
  });

  it('keeps the position across a recovery load', () => {
    const player = new TimelinePlayback(60_000);
    const audio = makeAudioElement();
    player.attach(audio.element);
    player.seek(42_000);

    audio.element.currentTime = 0;
    audio.element.dispatchEvent(new Event('emptied'));
    audio.element.dispatchEvent(new Event('timeupdate'));
    expect(player.currentMs).toBe(42_000);
    audio.element.dispatchEvent(new Event('loadedmetadata'));

    expect(player.currentMs).toBe(42_000);
    expect(audio.element.currentTime).toBe(42);
    player.destroy();
  });

  it('lets a seek during recovery win', () => {
    const player = new TimelinePlayback(60_000);
    const audio = makeAudioElement();
    player.attach(audio.element);
    player.seek(42_000);
    audio.element.currentTime = 0;
    audio.element.dispatchEvent(new Event('emptied'));

    player.seek(18_000);
    audio.element.currentTime = 0;
    audio.element.dispatchEvent(new Event('timeupdate'));
    audio.element.dispatchEvent(new Event('loadedmetadata'));

    expect(player.currentMs).toBe(18_000);
    expect(audio.element.currentTime).toBe(18);
    player.destroy();
  });

  it('toggle after a native pause resumes', async () => {
    installFrameMocks();
    const player = new TimelinePlayback(10_000);
    const audio = makeAudioElement();
    player.attach(audio.element);
    player.play();
    await Promise.resolve();
    audio.setPaused(true);
    audio.element.dispatchEvent(new Event('pause'));
    player.toggle();
    expect(audio.play).toHaveBeenCalledTimes(2);
    player.destroy();
  });

  it('rejected play leaves paused true', async () => {
    const player = new TimelinePlayback(10_000);
    const audio = makeAudioElement({ rejectPlay: true });
    player.attach(audio.element);
    player.play();
    await Promise.resolve();
    expect(player.paused).toBe(true);
    player.destroy();
  });

  it('detach removes all native listeners', () => {
    const player = new TimelinePlayback(10_000);
    const audio = makeAudioElement();
    const remove = vi.spyOn(audio.element, 'removeEventListener');
    player.attach(audio.element);
    player.detach();
    expect(remove.mock.calls.map(([event]) => event)).toEqual([
      'play',
      'playing',
      'pause',
      'emptied',
      'loadedmetadata',
      'timeupdate',
      'ended',
    ]);
    expect(player.paused).toBe(true);
  });
});
