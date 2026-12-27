/** Scroll maths, free of the DOM. All values are CSS pixels from the top of the page. */
const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));

export interface Span {
  readonly top: number;
  readonly height: number;
}

export interface Viewport {
  readonly scrollTop: number;
  readonly height: number;
  readonly pageHeight: number;
}

const scrolled = ({ scrollTop, height, pageHeight }: Viewport): number =>
  clamp(scrollTop / Math.max(1, pageHeight - height));

/**
 * Where the tip of the line is. It runs at 62% of the viewport and moves to its bottom edge at the
 * end of the page, so the last section can finish.
 */
export const headTarget = (view: Viewport): number =>
  view.scrollTop + view.height * (0.62 + 0.38 * scrolled(view) ** 3);

export const drawn = (head: number, span: Span): number => clamp((head - span.top) / span.height);

/** The section under the middle of the viewport. It decides the music and the highlighted link. */
export function activeIndex(view: Viewport, spans: readonly Span[]): number {
  const middle = view.scrollTop + view.height / 2;
  return Math.max(
    0,
    spans.findLastIndex((span) => middle >= span.top),
  );
}

/**
 * Position of the small tram on the bar, 0–1. The bar has one equal cell per section, without the
 * first and the last: the tram waits at the left end until the first ends, then crosses one cell
 * per section.
 */
export function barProgress(view: Viewport, spans: readonly Span[]): number {
  if (scrolled(view) > 0.995) return 1;
  const index = activeIndex(view, spans);
  const span = spans[index];
  if (!span || index === 0) return 0;
  const inside = clamp((view.scrollTop + view.height / 2 - span.top) / span.height);
  return clamp((index - 1 + inside) / (spans.length - 2));
}
