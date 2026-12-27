import { describe, expect, it } from 'vitest';
import { FakeStorage } from '../../../tests/fakeStorage';
import { timelineContext, type TimelineDoc } from './document';
import type { PlanSection } from './order';
import { TimelineEditor } from './TimelineEditor.svelte';
import { createTimelineDraftStore } from './timelineDraftStore';

const plan = ['a', 'b'].map((id): PlanSection => ({
  id,
  kind: 'verse',
  delivery: [],
  instrumental: false,
}));
const lyrics = [{ section_id: 'a', lines: [1, 2].map((n) => ({ text: `${n}`, delivery: [] })) }];
const ctx = timelineContext(60_000, plan, lyrics);
const links = { planVersionId: 'plan', lyricsVersionId: 'lyrics' };
const base = { id: 'v1', versionNumber: 1 };
const doc: TimelineDoc = {
  sections: [
    { section_id: 'a', start_ms: 0, end_ms: 30_000 },
    { section_id: 'b', start_ms: 30_000, end_ms: 60_000 },
  ],
  lines: [],
};
const boundary = { sectionId: 'b', edge: 'start' } as const;

function setup(storage = new FakeStorage()) {
  let clock = 0;
  const store = createTimelineDraftStore(storage);
  const make = () =>
    new TimelineEditor({ store, userId: 'u', audioId: 'x', now: () => new Date(++clock * 1000) });
  const editor = make();
  editor.start({ ctx, links, base, baseDoc: doc }, doc, 'a');
  return { store, editor, make };
}

describe('TimelineEditor', () => {
  it('is dirty only while it differs from its base, and a new timeline always is', () => {
    const { editor } = setup();
    expect(editor.dirty).toBe(false);
    editor.moveBoundary(boundary, 31_000);
    expect(editor.dirty).toBe(true);
    editor.moveBoundary(boundary, 30_000);
    expect(editor.dirty).toBe(false);
    editor.start({ ctx, links, base: null, baseDoc: null }, doc, 'a');
    expect(editor.dirty).toBe(true);
  });

  it('makes a drag one undo step, and a cancelled drag none', () => {
    const { editor } = setup();
    editor.beginDrag();
    editor.dragTo(boundary, 35_000);
    editor.dragTo(boundary, 40_000);
    editor.endDrag();
    expect(editor.doc!.sections[1]!.start_ms).toBe(40_000);
    editor.undo();
    expect(editor.doc).toBe(doc);
    expect(editor.canUndo).toBe(false);

    editor.beginDrag();
    editor.dragTo(boundary, 40_000);
    editor.cancelDrag();
    expect(editor.doc).toBe(doc);
    expect(editor.canUndo).toBe(false);
  });

  it('takes back taps one by one, and never an edit made before the tapping', () => {
    const { editor } = setup();
    editor.moveBoundary(boundary, 31_000);
    editor.beginTapping();
    expect(editor.canUndo).toBe(false);
    editor.tap(5_000);
    editor.tap(9_000);
    expect(editor.doc!.lines.map((line) => [line.start_ms, line.end_ms])).toEqual([
      [5_000, 9_000],
      [9_000, 31_000],
    ]);
    expect(editor.tapTarget(10_000)).toBeNull();
    editor.undo();
    expect(editor.doc!.lines.map((line) => [line.start_ms, line.end_ms])).toEqual([
      [5_000, 31_000],
    ]);
    expect(editor.tapTarget(9_000)?.lineIndex).toBe(1);
    editor.undo();
    expect(editor.canUndo).toBe(false);
    editor.endTapping();
    editor.undo();
    expect(editor.doc).toBe(doc);
  });

  it('keeps the section it taps in, and lets a later session continue', () => {
    const { editor } = setup();
    editor.beginTapping();
    editor.tap(5_000);
    editor.select('b');
    expect(editor.selectedId).toBe('a');
    editor.endTapping();
    editor.select('b');
    expect(editor.selectedId).toBe('b');

    editor.select('a');
    editor.beginTapping();
    expect(editor.canUndo).toBe(false);
    expect(editor.tapTarget(0)?.lineIndex).toBe(1);
  });

  it('keeps a draft while dirty, and removes it once the base holds the same times', () => {
    const { editor, store } = setup();
    editor.moveBoundary(boundary, 31_000);
    editor.persist();
    expect(store.load('u', 'x')).toMatchObject({ base, links, doc: editor.doc });
    editor.rebase({ id: 'v2', versionNumber: 2 }, editor.doc);
    editor.persist();
    expect(store.load('u', 'x')).toBeNull();
  });

  it('never stores the middle of a drag, and announces its end so the result is stored', () => {
    const { editor, store } = setup();
    editor.moveBoundary(boundary, 31_000);
    const settled = editor.doc;
    editor.beginDrag();
    editor.dragTo(boundary, 45_000);
    editor.persist();
    expect(store.load('u', 'x')?.doc).toEqual(settled);
    const revision = editor.revision;
    editor.endDrag();
    expect(editor.revision).toBeGreaterThan(revision);
    editor.persist();
    expect(store.load('u', 'x')?.doc.sections[1]!.start_ms).toBe(45_000);
  });

  it('ends a drag when tapping begins, so the taps are stored and can be undone', () => {
    const { editor, store } = setup();
    editor.select('a');
    editor.beginDrag();
    editor.beginTapping();
    editor.tap(20_000);
    editor.persist();
    expect(editor.doc).not.toEqual(doc);
    expect(store.load('u', 'x')?.doc).toEqual(editor.doc);
    editor.undo();
    expect(editor.doc).toEqual(doc);
  });

  it("does not remove another editor's draft", () => {
    const { editor, store, make } = setup();
    editor.moveBoundary(boundary, 31_000);
    editor.persist();
    const other = make();
    other.start({ ctx, links, base, baseDoc: doc }, doc, 'a');
    other.moveBoundary(boundary, 33_000);
    other.persist();
    expect(editor.ownsStoredRecord()).toBe(false);
    editor.undo();
    editor.persist();
    expect(store.load('u', 'x')?.doc.sections[1]!.start_ms).toBe(33_000);
  });

  it('drops a stored record of the wrong shape', () => {
    const storage = new FakeStorage();
    const key = 'apex:studio:timeline-draft:v1:u:x';
    const record = {
      savedAt: '2026-12-25T00:00:00Z',
      base,
      links,
      doc: { sections: [{}], lines: [] },
    };
    storage.setItem(key, JSON.stringify(record));
    expect(createTimelineDraftStore(storage).load('u', 'x')).toBeNull();
    expect(storage.getItem(key)).toBeNull();
  });
});
