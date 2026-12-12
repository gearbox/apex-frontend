import type { components } from '$lib/api/types';

export type MockChat = components['schemas']['ChatOut'];
export type MockChatMessage = components['schemas']['MessageOut'];
export type MockChatMemoryDraft = components['schemas']['MemoryDraftOut'];

export function makeChat(overrides: Partial<MockChat> = {}): MockChat {
  const now = new Date().toISOString();
  return {
    id: 'chat_mock_001',
    artist_id: 'artist_mock_001',
    title: 'A first question',
    message_count: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeChatMessage(overrides: Partial<MockChatMessage> = {}): MockChatMessage {
  return {
    id: 'chat_message_mock_001',
    chat_id: 'chat_mock_001',
    position: 1,
    role: 'user',
    status: 'complete',
    content: 'What do you remember?',
    truncated: false,
    memory_ids_used: [],
    error_code: null,
    revision: 1,
    created_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
    ...overrides,
  };
}

export function makeChatMemoryDraft(
  overrides: Partial<MockChatMemoryDraft> = {},
): MockChatMemoryDraft {
  return {
    id: 'memory_draft_mock_001',
    chat_id: 'chat_mock_001',
    source_message_id: 'chat_message_mock_001',
    status: 'pending',
    draft: null,
    error_code: null,
    revision: 1,
    created_at: new Date().toISOString(),
    finished_at: null,
    ...overrides,
  };
}

export function makeSendOut(
  chatId = 'chat_mock_001',
  userOverrides: Partial<MockChatMessage> = {},
  artistOverrides: Partial<MockChatMessage> = {},
): components['schemas']['SendOut'] {
  return {
    user_message: makeChatMessage({
      id: 'chat_user_mock_001',
      chat_id: chatId,
      position: 1,
      role: 'user',
      status: 'complete',
      ...userOverrides,
    }),
    artist_message: makeChatMessage({
      id: 'chat_artist_mock_001',
      chat_id: chatId,
      position: 2,
      role: 'artist',
      status: 'pending',
      content: '',
      finished_at: null,
      ...artistOverrides,
    }),
  };
}
