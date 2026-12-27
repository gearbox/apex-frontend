import { afterEach, describe, expect, it } from 'vitest';
import {
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
} from './chat/chatMemoryDraftFlows.svelte';
import { clearStudioSessionStateForUser } from './sessionState';
import { timelineDraftStore, type StoredTimelineDraft } from './timeline/timelineDraftStore';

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

  it('clears timeline drafts for the selected user only', () => {
    const record: StoredTimelineDraft = {
      savedAt: '2026-12-25T00:00:00.000Z',
      base: null,
      links: { planVersionId: 'plan', lyricsVersionId: null },
      doc: { sections: [], lines: [] },
    };
    timelineDraftStore.save('user-a', 'audio', record);
    timelineDraftStore.save('user-b', 'audio', record);

    clearStudioSessionStateForUser('user-a');

    expect(timelineDraftStore.load('user-a', 'audio')).toBeNull();
    expect(timelineDraftStore.load('user-b', 'audio')).toEqual(record);
    timelineDraftStore.clearUser('user-b');
  });
});
