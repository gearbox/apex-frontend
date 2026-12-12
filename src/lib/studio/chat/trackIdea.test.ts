import { describe, expect, it } from 'vitest';
import { selectedTextWithin, trackIdeaExcerpt } from './trackIdea';
import { STUDIO_LIMITS } from '$lib/studio/limits';
import { exceedsBrief, trackIdeaTitle } from '$lib/studio/trackIdea';

describe('track idea helpers', () => {
  it('uses a selection only when both ends are inside the message text', () => {
    const root = document.createElement('p');
    const inner = document.createTextNode('message text');
    const outside = document.createTextNode('outside text');
    root.append(inner);
    const selection = (anchorNode: Node, focusNode: Node, text: string) =>
      ({ anchorNode, focusNode, toString: () => text }) as Selection;

    expect(selectedTextWithin(root, selection(inner, inner, '  selected  '))).toBe('  selected  ');
    expect(selectedTextWithin(root, selection(inner, inner, '   '))).toBe('');
    expect(selectedTextWithin(root, selection(inner, outside, 'partial selection'))).toBe('');
    expect(selectedTextWithin(null, selection(inner, inner, 'selected'))).toBe('');
  });

  it('falls back to the whole message and derives a bounded one-line title', () => {
    expect(trackIdeaExcerpt('Whole message', '  selected line  ')).toEqual({
      text: '  selected line  ',
      fromSelection: true,
    });
    expect(trackIdeaExcerpt('Whole message', '   ')).toEqual({
      text: 'Whole message',
      fromSelection: false,
    });
    expect(trackIdeaTitle('A title\nthen another line')).toBe('A title');
  });

  it('counts the brief limit in Unicode code points', () => {
    expect(exceedsBrief('🙂'.repeat(STUDIO_LIMITS.runBrief))).toBe(false);
    expect(exceedsBrief('🙂'.repeat(STUDIO_LIMITS.runBrief + 1))).toBe(true);
  });
});
