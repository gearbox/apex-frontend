import type { Mix, PartId } from '../mix/arrangement';
import type { SectionId } from '../sections';

/**
 * The page's music, as the rest of the page sees it. Create one per press of Play, inside the click
 * handler: browsers only allow sound that starts from a tap.
 */
export interface PageAudio {
  /** Start playing with the arrangement of `section`. Rejects if the browser refuses audio. */
  start(section: SectionId): Promise<void>;
  /** Re-arrange for the section now on screen. */
  enter(section: SectionId): void;
  /**
   * What the `mix` section plays. Heard only while that section is on screen. With `from`, the song
   * jumps to that part on the next beat, so the change can be heard at once.
   */
  setMix(mix: Mix, from?: PartId): void;
  /** Where the toy sequencer is: whole numbers are the starts of its parts. */
  position(): number;
  meow(): void;
  /** Loudness per frequency bin, 0–255. Read once per frame. */
  bins(): Uint8Array;
  stop(): void;
}
