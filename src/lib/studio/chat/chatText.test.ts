import { describe, expect, it } from 'vitest';
import { deriveOneLineTitle } from '../text';
import { deriveMemoryTitle } from '../memoryDraft';
import { CHAT_LIMITS } from './chatLimits';
import { deriveChatTitle, messageLength, normalizeMessage } from './chatText';

describe('chat text', () => {
  it('normalizes line endings, NFC and surrounding whitespace before counting', () => {
    expect(normalizeMessage('  cafe\u0301\r\n  night  ')).toBe('café\n  night');
    expect(messageLength('🙂'.repeat(4000) + '   ')).toBe(4000);
    expect(messageLength('🙂'.repeat(4001))).toBe(4001);
  });

  it('derives the chat title using the shared one-line title rule', () => {
    const question = '  First line  \nsecond line';
    expect(deriveChatTitle(question)).toBe('First line');
    expect(Array.from(deriveChatTitle('x'.repeat(121))).length).toBe(CHAT_LIMITS.title);
    expect(deriveOneLineTitle('   \n  ', 120)).toBe('');
  });

  it('preserves deriveMemoryTitle behavior through the extraction', () => {
    expect(deriveMemoryTitle(' \n café   after rain \nsecond')).toBe('café after rain');
    expect(deriveMemoryTitle('x'.repeat(121))).toBe('x'.repeat(120));
  });
});
