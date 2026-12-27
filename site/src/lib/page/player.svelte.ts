/**
 * Play and stop around `PageAudio`. It outlives the songs: it remembers the section on screen and
 * the visitor's mix, and hands both to every new one.
 */
import type { PageAudio } from '../audio/pageAudio';
import { SynthSong } from '../audio/synthSong';
import type { Mix, PartId } from '../mix/arrangement';
import type { SectionId } from '../sections';

export type PlayerStatus = 'idle' | 'loading' | 'playing';

export class Player {
  status = $state<PlayerStatus>('idle');
  readonly #create: () => PageAudio;
  #audio: PageAudio | undefined;
  #section: SectionId = 'start';
  #mix: Mix | undefined;

  constructor(create: () => PageAudio = () => new SynthSong()) {
    this.#create = create;
  }

  get playing(): boolean {
    return this.status === 'playing';
  }

  /** Call inside the click: a browser only allows sound that starts from a tap. */
  async toggle(): Promise<void> {
    if (this.#audio) return this.stop();
    let audio: PageAudio | undefined;
    try {
      audio = this.#create();
      this.#audio = audio;
      this.status = 'loading';
      if (this.#mix) audio.setMix(this.#mix);
      await audio.start(this.#section);
    } catch {
      // The browser refused audio, or has none. The page carries on without it.
      if (this.#audio === audio) this.stop();
      return;
    }
    // Stopped meanwhile? Then tear down whatever `start` set up after that.
    if (this.#audio === audio) this.status = 'playing';
    else audio.stop();
  }

  stop(): void {
    const audio = this.#audio;
    this.#audio = undefined;
    this.status = 'idle';
    audio?.stop();
  }

  /** Stop when the tab is hidden. The returned function stops too: call it when the page goes. */
  attach(): () => void {
    const hide = () => {
      if (document.hidden) this.stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      this.stop();
    };
  }

  enter(section: SectionId): void {
    this.#section = section;
    this.#audio?.enter(section);
  }

  setMix(mix: Mix, from?: PartId): void {
    this.#mix = mix;
    this.#audio?.setMix(mix, from);
  }

  meow(): void {
    this.#audio?.meow();
  }

  /** Loudness per frequency bin, or nothing while silent. */
  bins(): Uint8Array | undefined {
    return this.playing ? this.#audio?.bins() : undefined;
  }

  /** Where the toy sequencer is, in parts. */
  position(): number {
    return (this.playing && this.#audio?.position()) || 0;
  }
}
