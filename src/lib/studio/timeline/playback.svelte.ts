import { claimAudioFocus, releaseAudioFocus } from '$lib/media/audioFocus';

/** Shared playback state for the timeline page; the protected MediaAudio element is attached by the page. */
export class TimelinePlayback {
  currentMs = $state(0);
  durationMs = $state(0);
  paused = $state(true);

  private element: HTMLAudioElement | null = null;
  private readonly owner = Symbol('timeline-playback');
  private frame = 0;
  private restoreMs: number | null = null;
  private readonly onPlay = () => this.sync();
  private readonly onPlaying = () => this.sync();
  private readonly onPause = () => this.sync();
  private readonly onEmptied = () => {
    if (this.restoreMs === null) this.restoreMs = this.currentMs;
    this.sync();
  };
  private readonly onLoadedMetadata = () => {
    if (this.restoreMs === null || !this.element) return;
    this.element.currentTime = this.restoreMs / 1000;
    this.restoreMs = null;
    this.sync();
  };
  private readonly onTimeUpdate = () => this.sync();
  private readonly onEnded = () => {
    this.sync();
    this.currentMs = this.durationMs;
  };

  constructor(durationMs: number) {
    this.durationMs = Math.max(0, durationMs);
  }

  /** Reads the media element at the moment a tap is handled, not the last animation frame. */
  positionMs(): number {
    if (!this.element || this.restoreMs !== null || !Number.isFinite(this.element.currentTime)) {
      return this.currentMs;
    }
    return Math.max(0, Math.min(this.durationMs, this.element.currentTime * 1000));
  }

  attach(element: HTMLAudioElement): void {
    if (this.element === element) return;
    this.detach();
    this.element = element;
    element.addEventListener('play', this.onPlay);
    element.addEventListener('playing', this.onPlaying);
    element.addEventListener('pause', this.onPause);
    element.addEventListener('emptied', this.onEmptied);
    element.addEventListener('loadedmetadata', this.onLoadedMetadata);
    element.addEventListener('timeupdate', this.onTimeUpdate);
    element.addEventListener('ended', this.onEnded);
    element.currentTime = this.currentMs / 1000;
    this.sync();
  }

  play(): void {
    if (!this.element) return;
    void this.element.play().then(
      () => {},
      () => {
        this.sync();
        releaseAudioFocus(this.owner);
      },
    );
  }

  pause(): void {
    this.element?.pause();
    this.sync();
  }

  toggle(): void {
    if (this.element ? this.element.paused : this.paused) this.play();
    else this.pause();
  }

  seek(milliseconds: number): void {
    const next = Math.max(
      0,
      Math.min(this.durationMs, Number.isFinite(milliseconds) ? milliseconds : 0),
    );
    this.currentMs = next;
    if (this.restoreMs !== null) this.restoreMs = next;
    if (this.element) this.element.currentTime = next / 1000;
  }

  destroy(): void {
    this.pause();
    this.detach();
  }

  private sync(): void {
    const element = this.element;
    if (!element) {
      this.paused = true;
      this.cancelFrame();
      releaseAudioFocus(this.owner);
      return;
    }
    if (this.restoreMs === null && Number.isFinite(element.currentTime)) {
      this.currentMs = Math.max(0, Math.min(this.durationMs, element.currentTime * 1000));
    }
    this.paused = element.paused;
    if (this.paused) {
      this.cancelFrame();
      releaseAudioFocus(this.owner);
      return;
    }
    claimAudioFocus(this.owner, () => this.pause());
    if (!this.frame) this.scheduleFrame();
  }

  private scheduleFrame(): void {
    this.cancelFrame();
    const tick = () => {
      if (!this.element || this.element.paused) {
        this.frame = 0;
        this.sync();
        return;
      }
      this.readPosition();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private readPosition(): void {
    if (!this.element || this.restoreMs !== null || !Number.isFinite(this.element.currentTime))
      return;
    this.currentMs = Math.max(0, Math.min(this.durationMs, this.element.currentTime * 1000));
  }

  private cancelFrame(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  detach(): void {
    if (!this.element) return;
    this.cancelFrame();
    releaseAudioFocus(this.owner);
    this.element.removeEventListener('play', this.onPlay);
    this.element.removeEventListener('playing', this.onPlaying);
    this.element.removeEventListener('pause', this.onPause);
    this.element.removeEventListener('emptied', this.onEmptied);
    this.element.removeEventListener('loadedmetadata', this.onLoadedMetadata);
    this.element.removeEventListener('timeupdate', this.onTimeUpdate);
    this.element.removeEventListener('ended', this.onEnded);
    this.element = null;
    this.restoreMs = null;
    this.paused = true;
  }
}
