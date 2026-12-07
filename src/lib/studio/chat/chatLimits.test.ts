import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS } from './chatLimits';

describe('CHAT_LIMITS', () => {
  it('pins the artist chat contract limits', () => {
    expect(CHAT_LIMITS).toEqual({
      message: 4000,
      title: 120,
      chatsPerArtist: 50,
      messagesPerChat: 200,
      pageSize: 30,
      counterFrom: 3600,
    });
  });
});
