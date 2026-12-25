/**
 * Reports every observed element as visible, the way a browser does for a sentinel already in view.
 * It answers after a frame, not in a microtask: a paging loop would otherwise starve the test timers
 * and hang the run instead of failing it.
 */
export class IntersectingObserver {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly callback: IntersectionObserverCallback) {}

  observe(target: Element): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () =>
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        ),
      16,
    );
  }

  unobserve(): void {
    clearTimeout(this.timer);
  }

  disconnect(): void {
    clearTimeout(this.timer);
  }
}
