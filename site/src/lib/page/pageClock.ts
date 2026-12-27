/**
 * The page's one frame loop; components never start their own. Sections are measured when they
 * resize, never during a frame: a frame reads the scroll position and the viewport height only.
 *
 * Under reduced motion there is no loop. A frame is drawn when the page scrolls, resizes or asks
 * for one with `wake`.
 */
import { activeIndex, drawn, headTarget, type Span, type Viewport } from '../scroll/progress';
import { SECTION_IDS, type SectionId } from '../sections';

export interface Frame {
  /** Milliseconds, for idle motion. */
  readonly now: number;
  readonly view: Viewport;
  /** The eased tip of the line. */
  readonly head: number;
  readonly active: SectionId;
  /** `prefers-reduced-motion`. */
  readonly calm: boolean;
}

export interface Subscriber {
  /** Runs on mount and on resize. The only place to read layout. */
  measure?(): void;
  /** Runs once per frame. */
  frame(frame: Frame): void;
}

interface PageClock {
  /** Returns the unsubscribe. */
  add(subscriber: Subscriber): () => void;
}

/** How far a value moves towards its target in `dt` ms: the same at 60 and at 120 Hz. */
export const easing = (dt: number): number => 1 - Math.exp(-Math.min(dt, 100) / 120);

export class Clock implements PageClock {
  readonly #subscribers = new Set<Subscriber>();
  readonly #sections = new Map<SectionId, Element>();
  /** The measured sections in reading order, and where each one is. */
  #ids: readonly SectionId[] = [];
  #spans: readonly Span[] = [];
  #pageHeight = 0;
  #calm: MediaQueryList | undefined;
  #request: number | undefined;
  #head: number | undefined;
  #last: number | undefined;

  add(subscriber: Subscriber): () => void {
    this.#subscribers.add(subscriber);
    return () => void this.#subscribers.delete(subscriber);
  }

  /** A section says where it is, before the clock starts. */
  section(id: SectionId, element: Element): () => void {
    this.#sections.set(id, element);
    return () => void this.#sections.delete(id);
  }

  get spans(): readonly Span[] {
    return this.#spans;
  }

  /** How much of a section's line is drawn, 0–1. All of it under reduced motion. */
  progress(frame: Frame, id: SectionId): number {
    if (frame.calm) return 1;
    const span = this.#spans[this.#ids.indexOf(id)];
    return span ? drawn(frame.head, span) : 0;
  }

  /** Is any of the section on screen? */
  visible({ scrollTop, height }: Viewport, id: SectionId): boolean {
    const span = this.#spans[this.#ids.indexOf(id)];
    return !!span && span.top < scrollTop + height && span.top + span.height > scrollTop;
  }

  /** Draw one more frame. Needed only where there is no loop. */
  wake = (): void => {
    if (this.#calm && this.#request === undefined && !document.hidden)
      this.#request = requestAnimationFrame(this.#tick);
  };

  /** Call once, in the browser. Returns the stop. */
  start(): () => void {
    this.#calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Reports every observed element once at the start, which is the first measurement.
    const observer = new ResizeObserver(() => this.#measure());
    for (const element of this.#sections.values()) observer.observe(element);
    observer.observe(document.body);
    // A late font can move a drawing inside a section without changing the section's size.
    void document.fonts?.ready.then(() => this.#calm && this.#measure());

    window.addEventListener('scroll', this.wake, { passive: true });
    window.addEventListener('resize', this.wake);
    document.addEventListener('visibilitychange', this.#visibility);
    this.#calm.addEventListener('change', this.wake);

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', this.wake);
      window.removeEventListener('resize', this.wake);
      document.removeEventListener('visibilitychange', this.#visibility);
      this.#calm?.removeEventListener('change', this.wake);
      this.#halt();
      this.#calm = undefined;
    };
  }

  #measure(): void {
    const { scrollY } = window;
    this.#ids = SECTION_IDS.filter((id) => this.#sections.has(id));
    this.#spans = this.#ids.map((id) => {
      const { top, height } = this.#sections.get(id)!.getBoundingClientRect();
      return { top: top + scrollY, height };
    });
    this.#pageHeight = document.documentElement.scrollHeight;
    for (const subscriber of this.#subscribers) subscriber.measure?.();
    this.wake();
  }

  #halt(): void {
    if (this.#request !== undefined) cancelAnimationFrame(this.#request);
    this.#request = undefined;
    this.#last = undefined;
  }

  #visibility = (): void => {
    if (document.hidden) this.#halt();
    else this.wake();
  };

  #tick = (now: number): void => {
    this.#request = undefined;
    const calm = this.#calm!.matches;
    const view = {
      scrollTop: window.scrollY,
      height: window.innerHeight,
      pageHeight: this.#pageHeight,
    };
    const target = headTarget(view);
    this.#head =
      calm || this.#head === undefined
        ? target
        : this.#head + (target - this.#head) * easing(now - (this.#last ?? now));
    this.#last = now;
    const active = this.#ids[activeIndex(view, this.#spans)] ?? 'start';
    const frame: Frame = { now, view, head: this.#head, active, calm };
    for (const subscriber of this.#subscribers) subscriber.frame(frame);
    if (!calm) this.wake();
  };
}
