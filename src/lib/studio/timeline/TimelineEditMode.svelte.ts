import { onDestroy, tick } from 'svelte';
import { ApiRequestError } from '$lib/api/errors';
import type {
  SavedTimeline,
  Timeline,
  TimelineCreate,
  TimelineSummary,
} from '$lib/queries/studioTimelines';
import { DraftAutosave } from '$lib/studio/draftAutosave.svelte';
import { timelineError } from '$lib/studio/formErrors';
import { componentSession } from '$lib/utils/sessionTracker';
import { shortcutLetter } from '$lib/utils/shortcuts';
import * as m from '$paraglide/messages';
import type { BoundaryRef } from './boundaries';
import { docToWire, sameDoc, type LineSpan, type TimelineDoc } from './document';
import type { TimelineEditSource } from './editSource';
import type { SectionLaneEditing } from './laneEditing';
import { lineKey } from './order';
import type { TimelinePlayback } from './playback.svelte';
import { seedFromPlan } from './seed';
import { TimelineDraftOffer } from './TimelineDraftOffer.svelte';
import { TimelineEditor } from './TimelineEditor.svelte';
import type { TimelineBase, TimelineDraftStore } from './timelineDraftStore';

/** Playback starts this long before the line to tap, so the user can hear it coming. */
const TAP_LEAD_IN_MS = 2000;

interface TimelineEditModeDeps {
  userId: string;
  audioId: string;
  store: TimelineDraftStore;
  source: TimelineEditSource;
  playback: Pick<TimelinePlayback, 'currentMs' | 'positionMs' | 'seek' | 'play' | 'pause'>;
  loadTimeline: (timelineId: string) => Promise<Timeline>;
  createTimeline: (body: TimelineCreate) => Promise<SavedTimeline>;
  showTimeline: (summary: TimelineSummary) => void;
  /** The server no longer has the audio version; the page's copy is stale. */
  onaudiogone: () => void;
  notify: (type: 'success' | 'info' | 'error', message: string) => void;
  now: () => Date;
}

/** The fields that hold typed times. They keep text the editor hasn't seen yet. */
interface TypedTimes {
  commitTypedTime: () => boolean;
  hasTypedTime: () => boolean;
}

/**
 * Edit mode of the timeline page: how it starts, taps along, saves and ends.
 * `TimelineEditor` owns the document and `TimelineDraftOffer` the draft kept from an earlier session;
 * the page owns the queries, the version on screen and playback.
 * Create it while the component initializes.
 */
export class TimelineEditMode {
  readonly editor: TimelineEditor;
  readonly autosave: DraftAutosave;
  readonly draft: TimelineDraftOffer;

  saving = $state(false);
  saveError = $state('');
  useAsCurrent = $state(true);
  confirmDiscard = $state(false);
  confirmClose = $state(false);
  baseMissing = $state(false);
  /** Set by the inspector while it is on screen. */
  inspector = $state<TypedTimes>();

  private readonly sessions = componentSession();

  readonly active = $derived.by(() => this.editor.active);
  readonly tapping = $derived.by(() => this.editor.tapping);
  readonly linksChanged = $derived.by(() => {
    const { links } = this.deps.source;
    const edited = this.editor.links;
    return (
      this.editor.active &&
      (!edited ||
        !links ||
        edited.planVersionId !== links.planVersionId ||
        edited.lyricsVersionId !== links.lyricsVersionId)
    );
  });
  readonly tapTarget = $derived.by(() =>
    this.editor.tapping ? this.editor.tapTarget(this.deps.playback.currentMs) : null,
  );
  /** The line the next tap would time, for the lyrics list. */
  readonly nextLineKey = $derived.by(() =>
    this.editor.selectedId && this.tapTarget
      ? lineKey(this.editor.selectedId, this.tapTarget.lineIndex)
      : null,
  );
  /** What the section lane needs while sections can be edited. */
  readonly lane = $derived.by<SectionLaneEditing | undefined>(() =>
    this.editor.active && !this.editor.tapping
      ? {
          selectedId: this.editor.selectedId,
          onselect: (sectionId) => this.chooseSection(sectionId),
          ondragstart: () => this.editor.beginDrag(),
          ondrag: (ref, milliseconds) => this.editor.dragTo(ref, milliseconds),
          ondragend: (keep) => (keep ? this.editor.endDrag() : this.editor.cancelDrag()),
        }
      : undefined,
  );
  readonly saveDisabled = $derived.by(
    () => this.saving || !this.editor.dirty || this.deps.source.audioGone || this.linksChanged,
  );

  constructor(private readonly deps: TimelineEditModeDeps) {
    const { userId, audioId, store, source, now } = deps;
    this.editor = new TimelineEditor({ store, userId, audioId, now });
    this.autosave = new DraftAutosave({
      revision: () => this.editor.revision,
      needsLocalCopy: () => this.editor.dirty,
      persist: () => this.editor.persist(),
      store,
      held: () => this.draft.present && !this.editor.active,
    });
    this.draft = new TimelineDraftOffer({
      userId,
      audioId,
      store,
      source,
      editing: () => this.editor.active,
      loadTimeline: deps.loadTimeline,
      onresume: (record, base, baseDoc) => {
        this.begin(record.doc, base, baseDoc);
        this.editor.adopt(record);
      },
      onerror: (message) => this.notifyError(message),
    });
    onDestroy(() => this.editor.endTapping());
  }

  // -- starting ----------------------------------------------------------------------------------

  /** Edit the version on screen. */
  start(): void {
    const { shown, shownDoc } = this.deps.source;
    // Another window may have stored a draft meanwhile. It is offered, not replaced.
    if (!shown || !shownDoc || this.draft.read()) return;
    this.begin(shownDoc, { id: shown.id, versionNumber: shown.version_number }, shownDoc);
  }

  /** Start the first timeline from the plan. */
  create(): void {
    const { context, versions } = this.deps.source;
    if (!context || versions.length > 0 || this.draft.read()) return;
    this.begin(seedFromPlan(context), null, null);
  }

  private begin(
    document: TimelineDoc,
    base: TimelineBase | null,
    baseDoc: TimelineDoc | null,
  ): void {
    const { context, links } = this.deps.source;
    if (!context || !links) return;
    const position = this.deps.playback.positionMs();
    const selectedId =
      document.sections.find((span) => span.start_ms <= position && position < span.end_ms)
        ?.section_id ??
      context.sections[0]?.id ??
      null;
    this.editor.start({ ctx: context, links, base, baseDoc }, document, selectedId);
    this.useAsCurrent = true;
    this.saveError = '';
    this.draft.clear();
  }

  // -- editing -----------------------------------------------------------------------------------

  chooseSection(sectionId: string, focusInspector = false): void {
    this.editor.select(sectionId);
    this.saveError = '';
    if (focusInspector) this.focusInspectorHeading();
  }

  moveToPlayhead(ref: BoundaryRef): void {
    this.editor.moveBoundary(ref, this.deps.playback.positionMs());
  }

  startSectionAtPlayhead(sectionId: string): void {
    this.editor.startSectionAt(sectionId, this.deps.playback.positionMs());
  }

  private focusInspectorHeading(): void {
    void tick().then(() => document.getElementById('section-inspector-heading')?.focus());
  }

  // -- tapping along -----------------------------------------------------------------------------

  startTapping(): void {
    this.editor.beginTapping();
    this.playToNextLine();
  }

  /** Play from two seconds before the next untimed line of the section. */
  playToNextLine(): void {
    const span = this.editor.doc?.sections.find(
      (item) => item.section_id === this.editor.selectedId,
    );
    const target = span && this.editor.tapTarget(span.start_ms);
    if (!target) return;
    this.deps.playback.seek(Math.max(0, target.minMs - TAP_LEAD_IN_MS));
    this.deps.playback.play();
  }

  tap(): void {
    this.editor.tap(this.deps.playback.positionMs());
    this.saveError = '';
  }

  undoLastTap(): void {
    if (!this.editor.canUndo) return;
    const before = this.editor.doc?.lines ?? [];
    this.editor.undo();
    const keyOf = (line: LineSpan) => lineKey(line.section_id, line.line_index);
    const kept = this.editor.doc?.lines.map(keyOf) ?? [];
    const removed = before.find((line) => !kept.includes(keyOf(line)));
    if (removed) this.deps.playback.seek(Math.max(0, removed.start_ms - TAP_LEAD_IN_MS));
  }

  stopTapping(): void {
    this.editor.endTapping();
    this.deps.playback.pause();
    this.focusInspectorHeading();
  }

  // -- keyboard ----------------------------------------------------------------------------------

  /** Edit mode's page-level keys. True when the key was one of them. */
  handleKeydown(event: KeyboardEvent): boolean {
    if (!this.editor.active) return false;
    const act = (action: () => void) => {
      event.preventDefault();
      action();
      return true;
    };
    const shortcut = shortcutLetter(event);
    if (shortcut === 's') return act(() => void this.save());
    if (shortcut === 'z') {
      const { target } = event;
      // The field's own undo.
      if (target instanceof Element && target.closest('input, textarea, [contenteditable="true"]'))
        return false;
      return act(() => (this.editor.tapping ? this.undoLastTap() : this.editor.undo()));
    }
    if (!this.editor.tapping) return false;
    if (event.key === 'Escape') return act(() => this.stopTapping());
    const modified = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
    if (event.code === 'KeyT' && !modified && !event.repeat) return act(() => this.tap());
    return false;
  }

  // -- leaving -----------------------------------------------------------------------------------

  close(): void {
    if (this.saving) return;
    // A typed time that can't be applied was never an edit: it doesn't hold the editor open.
    this.inspector?.commitTypedTime();
    // Write first, then look: this may be the first write the device refuses.
    this.autosave.persistNow();
    if (!this.autosave.storageAvailable && this.editor.dirty) {
      this.confirmClose = true;
      return;
    }
    this.closeAnyway();
  }

  /** Close without a stored copy; `close` has asked. */
  closeAnyway(): void {
    this.confirmClose = false;
    this.leave(() => this.editor.close());
  }

  requestDiscard(): void {
    if (!this.saving) this.confirmDiscard = true;
  }

  discard(): void {
    this.confirmDiscard = false;
    this.leave(() => this.editor.discard());
  }

  /** The page then shows the version that was edited. It isn't the one shown before when a save
   *  finished under further edits, or when a draft of another version was resumed. */
  private leave(end: () => void): void {
    const { source, showTimeline } = this.deps;
    const edited = source.versions.find((version) => version.id === this.editor.base?.id);
    end();
    this.saveError = '';
    if (edited && edited.id !== source.shown?.id) showTimeline(edited);
  }

  // -- saving ------------------------------------------------------------------------------------

  async save(): Promise<void> {
    const { editor, deps } = this;
    if (this.saving || editor.tapping || deps.source.audioGone || this.linksChanged) return;
    if (this.inspector?.commitTypedTime() === false) return;
    editor.endDrag();
    if (!editor.doc || !editor.dirty) return;
    const document = editor.doc;
    const parentId = editor.base?.id ?? null;
    const captured = this.sessions.capture();
    const body: TimelineCreate = {
      content: docToWire(document),
      parent_id: parentId,
      make_current: this.useAsCurrent,
    };
    this.autosave.persistNow();
    this.saving = true;
    this.saveError = '';
    try {
      const { timeline, created } = await deps.createTimeline(body);
      if (captured.active || editor.ownsStoredRecord()) {
        editor.rebase({ id: timeline.id, versionNumber: timeline.version_number }, document);
        this.autosave.persistNow();
      }
      const newer = captured.active && editor.dirty;
      const number = String(timeline.version_number);
      const message = newer
        ? m.studio_timeline_saved_newer({ number })
        : !created
          ? m.studio_timeline_save_replay({ number })
          : timeline.is_current
            ? m.studio_timeline_saved_current({ number })
            : m.studio_timeline_saved({ number });
      deps.notify('success', message);
      if (!captured.active || this.hasMoreThan(document)) return;
      editor.close();
      deps.showTimeline(timeline);
    } catch (error) {
      this.handleSaveError(error, document, parentId, captured.active);
    } finally {
      this.saving = false;
    }
  }

  /** The base is gone and the user chose to keep the edits as a version of their own. */
  saveSeparately(): void {
    this.editor.rebase(null, null);
    this.baseMissing = false;
    void this.save();
  }

  /** Whether there is more on screen than `document`, which was sent to the server. */
  private hasMoreThan(document: TimelineDoc): boolean {
    return (
      this.editor.tapping ||
      Boolean(this.inspector?.hasTypedTime()) ||
      !this.editor.doc ||
      !sameDoc(this.editor.doc, document)
    );
  }

  /** `onPage` is false when the user has left; then the result may only be announced. */
  private handleSaveError(
    error: unknown,
    document: TimelineDoc,
    parentId: string | null,
    onPage: boolean,
  ): void {
    const code = error instanceof ApiRequestError ? error.error : null;
    if (code === 'timeline_not_found' && parentId) {
      // After leaving there is nobody to ask: the draft stays, and Save asks after a resume.
      if (onPage) this.baseMissing = true;
      else this.notifyError(m.studio_timeline_save_error());
      return;
    }
    if (code === 'timeline_unchanged') {
      const number = String(this.editor.base?.versionNumber ?? '');
      this.deps.notify('info', m.studio_timeline_save_unchanged({ number }));
      if (!onPage) return;
      if (this.hasMoreThan(document)) this.editor.rebase(this.editor.base, document);
      else this.editor.discard();
      return;
    }
    if (code === 'audio_version_not_found') this.deps.onaudiogone();
    if (error instanceof ApiRequestError && code === 'document_invalid')
      console.debug('Timeline save validation failed.', issueCodes(error.detail));
    const message =
      code === 'audio_version_not_found'
        ? m.studio_timeline_audio_gone()
        : timelineError(error, m.studio_timeline_save_error());
    if (onPage) this.saveError = message;
    else this.notifyError(message);
  }

  /** An empty message means that something else already tells the user. */
  private notifyError(message: string): void {
    if (message) this.deps.notify('error', message);
  }
}

/** Paths and codes only: never the lyrics around them. */
function issueCodes(detail: unknown): Array<{ path: string; code: string }> {
  if (!detail || typeof detail !== 'object' || !('issues' in detail)) return [];
  if (!Array.isArray(detail.issues)) return [];
  return detail.issues.flatMap((issue) =>
    issue && typeof issue === 'object' && 'path' in issue && 'code' in issue
      ? [{ path: String(issue.path), code: String(issue.code) }]
      : [],
  );
}
