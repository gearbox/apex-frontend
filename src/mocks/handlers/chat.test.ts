import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import { completeMockMemoryDraft, resetChatMockStore } from './chat';

describe('chat memory draft mock lifecycle', () => {
  beforeEach(resetChatMockStore);
  afterEach(resetChatMockStore);

  it('completes a pending draft and increments its revision', async () => {
    const createdChat = await apiClient.POST('/v1/studio/artists/{artist_id}/chats', {
      params: { path: { artist_id: 'artist-test' } },
      body: { title: 'A story' },
    });
    const chatId = createdChat.data?.id;
    expect(chatId).toBeTruthy();
    if (!chatId) return;

    const sent = await apiClient.POST('/v1/studio/chats/{chat_id}/messages', {
      params: { path: { chat_id: chatId } },
      body: { client_message_id: 'client-1', content: 'The room smelled like rain.' },
    });
    const messageId = sent.data?.user_message.id;
    expect(messageId).toBeTruthy();
    if (!messageId) return;

    const requested = await apiClient.POST('/v1/studio/chat-messages/{message_id}/memory-draft', {
      params: {
        path: { message_id: messageId },
        header: { 'Idempotency-Key': 'draft-key-1' },
      },
    });
    expect(requested.response.status).toBe(202);
    expect(requested.data?.status).toBe('pending');
    if (!requested.data) return;

    const completed = completeMockMemoryDraft(requested.data.id, {
      title: 'The rainy room',
      body: 'The room smelled like rain.',
      themes: ['memory'],
      imagery: ['rain'],
    });
    expect(completed).toMatchObject({ status: 'complete', revision: 2 });

    const read = await apiClient.GET('/v1/studio/memory-drafts/{draft_id}', {
      params: { path: { draft_id: requested.data.id } },
    });
    expect(read.data).toMatchObject({
      status: 'complete',
      revision: 2,
      draft: { title: 'The rainy room' },
    });
  });
});
