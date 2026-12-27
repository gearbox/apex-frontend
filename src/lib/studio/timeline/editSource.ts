import type { TimelineSummary } from '$lib/queries/studioTimelines';
import type { TimelineContext, TimelineDoc } from './document';
import type { TimelineLinks } from './timelineDraftStore';

/** What the timeline page has loaded, for edit mode. It is read where it is needed, so give it
 *  getters over reactive state. */
export interface TimelineEditSource {
  /** `null` until the linked plan and lyrics are loaded: nothing can be checked without them. */
  readonly context: TimelineContext | null;
  readonly links: TimelineLinks | null;
  readonly versions: readonly TimelineSummary[];
  /** The version on screen, and its content once loaded. */
  readonly shown: TimelineSummary | null;
  readonly shownDoc: TimelineDoc | null;
  readonly audioGone: boolean;
}
