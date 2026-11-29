interface AudioOwner {
  id: symbol;
  pause: () => void;
}

let activeOwner: AudioOwner | null = null;

/** Claim the single playback slot, pausing whichever player currently owns it. */
export function claimAudioFocus(owner: symbol, pause: () => void): void {
  if (activeOwner?.id === owner) {
    activeOwner.pause = pause;
    return;
  }
  const previous = activeOwner;
  activeOwner = { id: owner, pause };
  previous?.pause();
}

/** Release the playback slot only when called by its current owner. */
export function releaseAudioFocus(owner: symbol): void {
  if (activeOwner?.id === owner) activeOwner = null;
}
