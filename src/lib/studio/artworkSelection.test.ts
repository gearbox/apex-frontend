import { describe, expect, it } from 'vitest';
import { createArtworkSelection } from './artworkSelection';
import { createSessionTracker } from '$lib/utils/sessionTracker';

describe('artwork selection', () => {
  it('begin supersedes and aborts the previous selection', () => {
    const selection = createArtworkSelection(createSessionTracker());
    const first = selection.begin();
    const second = selection.begin();

    expect(first.signal.aborted).toBe(true);
    expect(first.current).toBe(false);
    expect(second.signal.aborted).toBe(false);
    expect(second.current).toBe(true);
  });

  it('cancel makes the current token stale', () => {
    const selection = createArtworkSelection(createSessionTracker());
    const token = selection.begin();

    selection.cancel();

    expect(token.signal.aborted).toBe(true);
    expect(token.current).toBe(false);
  });

  it('a destroyed session makes tokens stale', () => {
    const session = createSessionTracker();
    const token = createArtworkSelection(session).begin();

    session.invalidate();

    expect(token.current).toBe(false);
  });
});
