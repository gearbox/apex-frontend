import { afterEach, describe, expect, it } from 'vitest';
import {
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
} from './chat/chatMemoryDraftFlows.svelte';
import { clearStudioSessionStateForUser } from './sessionState';

afterEach(clearAllMemoryDraftFlowsForTesting);

describe('Studio session cleanup', () => {
  it('clears memory draft flows for the selected user only', () => {
    const first = getMemoryDraftFlow('user-a', {
      messageId: 'message-a',
      chatId: 'chat-a',
      artistId: 'artist-a',
    });
    const other = getMemoryDraftFlow('user-b', {
      messageId: 'message-b',
      chatId: 'chat-b',
      artistId: 'artist-b',
    });

    clearStudioSessionStateForUser('user-a');

    expect(findFlow('user-a', first.messageId)).toBeUndefined();
    expect(findFlow('user-b', other.messageId)).toBe(other);
  });
});
