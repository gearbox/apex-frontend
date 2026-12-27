import type { StudioValidationIssue } from '$lib/studio/formErrors';
import type { LineSpan, SectionSpan, TimelineContext, TimelineDoc } from './document';
import { lineKey } from './order';

/** The server's cap on the stored JSON, which omits defaults (contract §16). */
const MAX_DOCUMENT_BYTES = 131_072;

interface Span {
  start_ms: number;
  end_ms: number;
}
interface Placed extends Span {
  path: string;
  rank: number;
}

/** The server's own checks (contract §16), with its codes, its paths and its order of issues. */
export function validateTimeline(doc: TimelineDoc, ctx: TimelineContext): StudioValidationIssue[] {
  const issues: StudioValidationIssue[] = [];
  const add = (path: string, code: string) => issues.push({ path, code });

  const range = (span: Span, path: string) => {
    if (!(0 <= span.start_ms && span.start_ms < span.end_ms && span.end_ms <= ctx.durationMs))
      add(path, 'span_out_of_range');
  };

  const sequence = (placed: readonly Placed[], kind: 'section' | 'line' | 'word') => {
    placed.forEach((item, index) => {
      const previous = placed[index - 1];
      if (previous && (item.rank < previous.rank || item.start_ms < previous.start_ms))
        add(item.path, `${kind}_order`);
    });
    let latestEnd = 0;
    // An empty or inverted span overlaps nothing; it is out of range already.
    for (const item of placed
      .filter((span) => span.start_ms < span.end_ms)
      .sort((a, b) => a.start_ms - b.start_ms)) {
      if (item.start_ms < latestEnd) add(item.path, `${kind}_overlap`);
      latestEnd = Math.max(latestEnd, item.end_ms);
    }
  };

  if (storedBytes(doc) > MAX_DOCUMENT_BYTES) add('', 'document_too_large');

  const timed = new Map<string, SectionSpan>();
  const placedSections: Placed[] = [];
  doc.sections.forEach((span, index) => {
    const path = `sections[${index}]`;
    range(span, path);
    const rank = ctx.rank.get(span.section_id);
    if (rank === undefined) add(path, 'unknown_section');
    if (timed.has(span.section_id)) {
      add(path, 'duplicate_section');
      return;
    }
    timed.set(span.section_id, span);
    if (rank !== undefined) placedSections.push({ ...span, path, rank });
  });
  sequence(placedSections, 'section');

  const seen = new Set<string>();
  const placedLines: Placed[] = [];
  doc.lines.forEach((line, index) => {
    const path = `lines[${index}]`;
    range(line, path);
    line.words.forEach((word, wordIndex) => {
      const wordPath = `${path}.words[${wordIndex}]`;
      range(word, wordPath);
      if (!(line.start_ms <= word.start_ms && word.end_ms <= line.end_ms))
        add(wordPath, 'word_outside_line');
    });
    sequence(
      line.words.map((word, rank) => ({ ...word, path: `${path}.words[${rank}]`, rank })),
      'word',
    );
    const key = lineKey(line.section_id, line.line_index);
    const duplicate = seen.has(key);
    seen.add(key);
    if (duplicate) add(path, 'duplicate_line');
    if (!isKnownLine(line, ctx)) {
      add(path, 'unknown_line');
      return;
    }
    const section = timed.get(line.section_id);
    if (!section) add(path, 'line_section_untimed');
    else if (!(section.start_ms <= line.start_ms && line.end_ms <= section.end_ms))
      add(path, 'line_outside_section');
    if (!duplicate) placedLines.push({ ...line, path, rank: lineRank(line, ctx) });
  });
  sequence(placedLines, 'line');
  return issues;
}

function isKnownLine(line: LineSpan, ctx: TimelineContext): boolean {
  return line.line_index >= 0 && line.line_index < (ctx.lineCounts.get(line.section_id) ?? 0);
}

/** Line order: the section's place in the plan, then the line's index. */
export function lineRank(
  line: { section_id: string; line_index: number },
  ctx: TimelineContext,
): number {
  return (ctx.rank.get(line.section_id) ?? 0) * 64 + line.line_index;
}

function storedBytes(doc: TimelineDoc): number {
  const stored = JSON.stringify(
    {
      sections: doc.sections,
      lines: doc.lines.length ? doc.lines : undefined,
    },
    (key, value: unknown) =>
      (key === 'words' && Array.isArray(value) && value.length === 0) ||
      (key === 'inferred' && value === false)
        ? undefined
        : value,
  );
  return new TextEncoder().encode(stored).length;
}
