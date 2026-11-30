import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimAudioFocus, releaseAudioFocus } from './audioFocus';

describe('audio focus', () => {
  afterEach(() => {
    releaseAudioFocus(ownerA);
    releaseAudioFocus(ownerB);
  });

  const ownerA = Symbol('a');
  const ownerB = Symbol('b');

  it('pauses the previous owner when another player starts', () => {
    const pauseA = vi.fn();
    const pauseB = vi.fn();
    claimAudioFocus(ownerA, pauseA);
    claimAudioFocus(ownerB, pauseB);
    expect(pauseA).toHaveBeenCalledOnce();
    expect(pauseB).not.toHaveBeenCalled();
  });

  it('does not let an old owner release a newer player', () => {
    claimAudioFocus(ownerA, vi.fn());
    const pauseB = vi.fn();
    claimAudioFocus(ownerB, pauseB);
    releaseAudioFocus(ownerA);
    claimAudioFocus(ownerA, vi.fn());
    expect(pauseB).toHaveBeenCalledOnce();
  });
});
