import { claimAudioFocus, releaseAudioFocus } from '$lib/media/audioFocus';

/** Shared playback state for the timeline page; the protected MediaAudio element is attached by the page. */
export class TimelinePlayback {
  currentMs = $state(0);
  durationMs = $state(0);
  paused = $state(true);

  private element: HTMLAudioElement | null = null;
  private readonly owner = Symbol('timeline-playback');
  private frame = 0;
  private readonly onTimeUpdate = () => this.readPosition();
  private readonly onEnded = () => {
    this.currentMs = this.durationMs;
    this.pause();
  };

  constructor(durationMs: number) {
    this.durationMs = Math.max(0, durationMs);
  }

  attach(element: HTMLAudioElement): void {
    if (this.element === element) return;
    this.detach();
    this.element = element;
    element.addEventListener('timeupdate', this.onTimeUpdate);
    element.addEventListener('ended', this.onEnded);
    element.currentTime = this.currentMs / 1000;
  }

  play(): void {
    if (!this.element) return;
    claimAudioFocus(this.owner, () => this.pause());
    void this.element.play().then(
      () => {
        this.paused = false;
        this.scheduleFrame();
      },
      () => {
        this.paused = true;
        releaseAudioFocus(this.owner);
      },
    );
  }

  pause(): void {
    this.element?.pause();
    this.paused = true;
    this.cancelFrame();
    releaseAudioFocus(this.owner);
    this.readPosition();
  }

  toggle(): void {
    if (this.paused) this.play();
    else this.pause();
  }

  seek(milliseconds: number): void {
    const next = Math.max(
      0,
      Math.min(this.durationMs, Number.isFinite(milliseconds) ? milliseconds : 0),
    );
    this.currentMs = next;
    if (this.element) this.element.currentTime = next / 1000;
  }

  destroy(): void {
    this.pause();
    this.detach();
  }

  private readPosition(): void {
    if (!this.element || !Number.isFinite(this.element.currentTime)) return;
    this.currentMs = Math.max(0, Math.min(this.durationMs, this.element.currentTime * 1000));
  }

  private scheduleFrame(): void {
    this.cancelFrame();
    const tick = () => {
      if (this.paused) return;
      this.readPosition();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private cancelFrame(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private detach(): void {
    if (!this.element) return;
    this.element.removeEventListener('timeupdate', this.onTimeUpdate);
    this.element.removeEventListener('ended', this.onEnded);
    this.element = null;
  }
}
