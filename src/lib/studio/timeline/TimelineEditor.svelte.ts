import { moveBoundary, startSectionAt, untimeSectionLines, type BoundaryRef } from './boundaries';
import { sameDoc, type TimelineContext, type TimelineDoc } from './document';
import { fillGaps } from './seed';
import { nextTapTarget, tapLine, type TapTarget } from './tapAlong';
import type {
  StoredTimelineDraft,
  TimelineBase,
  TimelineDraftStore,
  TimelineLinks,
} from './timelineDraftStore';

const MAX_UNDO = 100;

interface TimelineEditorDeps {
  store: TimelineDraftStore;
  userId: string;
  audioId: string;
  now: () => Date;
}

interface EditSession {
  ctx: TimelineContext;
  links: TimelineLinks;
  base: TimelineBase | null;
  /** The base's content; `null` for a new timeline, which is unsaved from the start. */
  baseDoc: TimelineDoc | null;
}

/** Section boundaries and line starts of one audio version, edited on the page. Every change goes
 *  through the pure functions beside this file, which only produce documents the server accepts. */
export class TimelineEditor {
  // Raw: a document can hold thousands of words, and edits replace it rather than change it.
  doc = $state.raw<TimelineDoc | null>(null);
  selectedId = $state<string | null>(null);
  /** Whether a boundary two sections share moves for both. */
  joined = $state(true);
  /** Counts changes, so watchers need not compare documents. */
  revision = $state(0);
  /** Set while the user taps along to the selected section. */
  tapping = $state(false);

  private session = $state.raw<EditSession | null>(null);
  private undoStack = $state.raw<readonly TimelineDoc[]>([]);
  /** Taps of this session that Undo can take back. */
  private taps = $state(0);
  private dragFrom: TimelineDoc | null = null;
  /** `savedAt` of the stored record this instance holds; a late save uses it to prove ownership. */
  private lastWrittenAt: string | undefined;

  readonly active = $derived(this.doc !== null);
  readonly dirty = $derived(this.isDirty());
  readonly canUndo = $derived(this.tapping ? this.taps > 0 : this.undoStack.length > 0);
  readonly canFill = $derived(
    this.doc !== null && this.session !== null && fillGaps(this.doc, this.session.ctx) !== this.doc,
  );

  constructor(private readonly deps: TimelineEditorDeps) {}

  get ctx(): TimelineContext | null {
    return this.session?.ctx ?? null;
  }
  get base(): TimelineBase | null {
    return this.session?.base ?? null;
  }
  get links(): TimelineLinks | null {
    return this.session?.links ?? null;
  }

  /** Edit `doc`: a version's content, a seed, or a stored draft. */
  start(session: EditSession, doc: TimelineDoc, selectedId: string | null): void {
    this.session = session;
    this.undoStack = [];
    this.endTapping();
    this.dragFrom = null;
    this.selectedId = selectedId;
    this.replace(doc);
  }

  /** Leave editing. The stored draft stays; see `discard`. */
  close(): void {
    this.session = null;
    this.undoStack = [];
    this.endTapping();
    this.dragFrom = null;
    this.selectedId = null;
    this.doc = null;
  }

  discard(): void {
    this.deps.store.remove(this.deps.userId, this.deps.audioId);
    this.lastWrittenAt = undefined;
    this.close();
  }

  /** Ignored while tapping: the taps, and what Undo takes back, belong to the section on screen. */
  select(sectionId: string): void {
    if (!this.tapping) this.selectedId = sectionId;
  }

  // -- edits: one undo step each -----------------------------------------------------------------

  moveBoundary(ref: BoundaryRef, targetMs: number): void {
    this.edit((doc, ctx) => moveBoundary(doc, ctx, ref, targetMs, this.joined));
  }
  startSectionAt(sectionId: string, atMs: number): void {
    this.edit((doc, ctx) => startSectionAt(doc, ctx, sectionId, atMs));
  }
  untimeLines(sectionId: string): void {
    this.edit((doc) => untimeSectionLines(doc, sectionId));
  }
  fillGaps(): void {
    this.edit(fillGaps);
  }

  undo(): void {
    if (!this.canUndo || this.dragFrom) return;
    if (this.tapping) this.taps -= 1;
    const previous = this.undoStack.at(-1);
    this.undoStack = this.undoStack.slice(0, -1);
    if (previous) this.replace(previous);
  }

  // -- a drag: previews, then one undo step or none ----------------------------------------------

  beginDrag(): void {
    this.dragFrom = this.doc;
  }
  /** Always measured from the document the drag began with, so passing a limit and coming back
   *  leaves nothing behind. */
  dragTo(ref: BoundaryRef, targetMs: number): void {
    if (!this.dragFrom || !this.session) return;
    const next = moveBoundary(this.dragFrom, this.session.ctx, ref, targetMs, this.joined);
    if (next !== this.doc) this.replace(next);
  }
  endDrag(): void {
    const from = this.dragFrom;
    this.dragFrom = null;
    if (!from || !this.doc || sameDoc(from, this.doc)) return;
    this.remember(from);
    // Now it is a decision, and a pause in the drag may have stored the times from before it.
    this.revision += 1;
  }
  cancelDrag(): void {
    const from = this.dragFrom;
    this.dragFrom = null;
    if (from && from !== this.doc) this.replace(from);
  }

  // -- tapping along -----------------------------------------------------------------------------

  beginTapping(): void {
    this.endDrag();
    this.taps = 0;
    this.tapping = true;
  }
  endTapping(): void {
    this.tapping = false;
    this.taps = 0;
  }
  /** The line a tap at `atMs` would time; `null` once the section has none left. */
  tapTarget(atMs: number): TapTarget | null {
    if (!this.tapping || !this.doc || !this.session || !this.selectedId) return null;
    return nextTapTarget(this.doc, this.session.ctx, this.selectedId, atMs);
  }
  tap(atMs: number): void {
    const target = this.tapTarget(atMs);
    const sectionId = this.selectedId;
    if (!target || !sectionId) return;
    this.edit((doc, ctx) => tapLine(doc, ctx, sectionId, target, atMs));
    this.taps += 1;
  }

  // -- saving ------------------------------------------------------------------------------------

  /** Continue from a version that now holds `doc`. */
  rebase(base: TimelineBase | null, baseDoc: TimelineDoc | null): void {
    if (this.session) this.session = { ...this.session, base, baseDoc };
  }

  /** Reads state, never the deriveds: a late save persists an editor whose component is gone, and
   *  Svelte answers a derived of a destroyed component with its stale value. */
  persist(): void {
    const { store, userId, audioId, now } = this.deps;
    if (!this.doc || !this.session) return;
    if (!this.isDirty()) {
      if (this.ownsStoredRecord()) store.remove(userId, audioId);
      this.lastWrittenAt = undefined;
      return;
    }
    const savedAt = now().toISOString();
    const { base, links } = this.session;
    // A drag in progress is not a decision yet.
    const record = { savedAt, base, links, doc: this.dragFrom ?? this.doc };
    if (store.save(userId, audioId, record)) this.lastWrittenAt = savedAt;
  }

  /** The stored record becomes this instance's own once it is resumed. */
  adopt(record: StoredTimelineDraft): void {
    this.lastWrittenAt = record.savedAt;
  }

  /** False once another editor of this audio version has written the stored record. */
  ownsStoredRecord(): boolean {
    const savedAt = this.deps.store.load(this.deps.userId, this.deps.audioId)?.savedAt;
    return savedAt === undefined || savedAt === this.lastWrittenAt;
  }

  private isDirty(): boolean {
    const baseDoc = this.session?.baseDoc;
    return this.doc !== null && (!baseDoc || !sameDoc(this.doc, baseDoc));
  }

  private edit(change: (doc: TimelineDoc, ctx: TimelineContext) => TimelineDoc): void {
    if (!this.doc || !this.session) return;
    const next = change(this.doc, this.session.ctx);
    if (next === this.doc) return;
    this.remember(this.doc);
    this.replace(next);
  }

  private remember(doc: TimelineDoc): void {
    this.undoStack = [...this.undoStack, doc].slice(-MAX_UNDO);
  }

  private replace(doc: TimelineDoc): void {
    this.doc = doc;
    this.revision += 1;
  }
}
