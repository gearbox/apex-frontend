import { onMount } from 'svelte';
import { ApiRequestError } from '$lib/api/errors';
import type { Timeline } from '$lib/queries/studioTimelines';
import { timelineError } from '$lib/studio/formErrors';
import { componentSession } from '$lib/utils/sessionTracker';
import * as m from '$paraglide/messages';
import { docFromWire, type TimelineDoc } from './document';
import type { TimelineEditSource } from './editSource';
import type { StoredTimelineDraft, TimelineBase, TimelineDraftStore } from './timelineDraftStore';
import { validateTimeline } from './validate';

interface TimelineDraftOfferDeps {
  userId: string;
  audioId: string;
  store: TimelineDraftStore;
  source: Pick<TimelineEditSource, 'context' | 'links' | 'versions' | 'audioGone'>;
  editing: () => boolean;
  loadTimeline: (timelineId: string) => Promise<Timeline>;
  /** Edit the draft. `base` is `null` when it started a new history or its base was deleted. */
  onresume: (
    draft: StoredTimelineDraft,
    base: TimelineBase | null,
    baseDoc: TimelineDoc | null,
  ) => void;
  onerror: (message: string) => void;
}

/** The draft this device keeps for an audio version, offered until it is resumed or discarded.
 *  Create it while the component initializes. */
export class TimelineDraftOffer {
  resuming = $state(false);
  private stored = $state<StoredTimelineDraft | null>(null);
  private readonly sessions = componentSession();

  /** Whether the draft still fits the audio's plan and lyrics. */
  readonly usable = $derived.by(() => {
    const { context, links } = this.deps.source;
    const draft = this.stored;
    return Boolean(
      draft &&
      context &&
      links &&
      draft.links.planVersionId === links.planVersionId &&
      draft.links.lyricsVersionId === links.lyricsVersionId &&
      validateTimeline(draft.doc, context).length === 0,
    );
  });
  /** The draft while its banner is up. */
  readonly offered = $derived.by(() => {
    const { context, audioGone } = this.deps.source;
    return !this.deps.editing() && context && !audioGone ? this.stored : null;
  });

  constructor(private readonly deps: TimelineDraftOfferDeps) {
    const { source, editing } = deps;
    $effect(() => {
      // A new version list may come from a save elsewhere, which also removed the draft.
      void source.versions;
      if (source.context && !editing()) this.read();
    });
    onMount(() => {
      const refresh = () => {
        if (document.visibilityState === 'visible' && source.context && !editing()) this.read();
      };
      document.addEventListener('visibilitychange', refresh);
      return () => document.removeEventListener('visibilitychange', refresh);
    });
  }

  /** A stored draft the editor hasn't taken over. Nothing may overwrite it. */
  get present(): boolean {
    return this.stored !== null;
  }

  /** Look again: another window may have stored, replaced or removed the draft. */
  read(): StoredTimelineDraft | null {
    const record = this.deps.store.load(this.deps.userId, this.deps.audioId);
    this.stored = record;
    return record;
  }

  /** The editor owns the record now. */
  clear(): void {
    this.stored = null;
  }

  discard(): void {
    this.deps.store.remove(this.deps.userId, this.deps.audioId);
    this.stored = null;
    this.resuming = false;
  }

  async resume(): Promise<void> {
    const record = this.read();
    if (!record || !this.usable) return;
    const captured = this.sessions.capture();
    // The page stays usable while the base loads. Only the draft still on offer may open the editor:
    // not one that was discarded or replaced meanwhile, and never over a newer editing session.
    const superseded = () =>
      !captured.active || this.offered?.savedAt !== record.savedAt || !this.usable;
    let base: TimelineBase | null = null;
    let baseDoc: TimelineDoc | null = null;
    if (record.base) {
      this.resuming = true;
      try {
        const fetched = await this.deps.loadTimeline(record.base.id);
        base = { id: fetched.id, versionNumber: fetched.version_number };
        baseDoc = docFromWire(fetched.content);
      } catch (error) {
        if (superseded()) return;
        if (!(error instanceof ApiRequestError) || error.error !== 'timeline_not_found') {
          this.deps.onerror(timelineError(error, m.studio_timeline_loading_error()));
          return;
        }
      } finally {
        this.resuming = false;
      }
      if (superseded()) return;
    }
    this.deps.onresume(record, base, baseDoc);
  }
}
