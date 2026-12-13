import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { makeChatMemoryDraft } from '../../mocks/factories/chat';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { server } from '../../mocks/server';
import { studioKeys, studioScopes } from './studio';
import {
  applyMemoryDraft,
  removeMemoryDraftsForChat,
  pendingMemoryDraftForMessage,
  requestMemoryDraftMutationOptions,
} from './chatMemoryDrafts';

describe('chat memory draft queries', () => {
  let queryClient: QueryClient | null = null;

  afterEach(() => {
    queryClient?.clear();
    vi.restoreAllMocks();
  });

  it('guards revisions, allowing equal REST revisions and rejecting equal event revisions', () => {
    queryClient = new QueryClient();
    const known = makeChatMemoryDraft({ id: 'draft-1', revision: 2, status: 'complete' });
    queryClient.setQueryData(studioKeys.memoryDraft(known.id), known);
    const equalEvent = {
      ...known,
      draft: { title: 'event', body: 'body', themes: [], imagery: [] },
    };
    expect(applyMemoryDraft(queryClient, equalEvent, 'event').draft).toBeNull();
    const equalRest = { ...known, draft: { title: 'rest', body: 'body', themes: [], imagery: [] } };
    expect(applyMemoryDraft(queryClient, equalRest, 'rest').draft?.title).toBe('rest');
    const older = { ...known, revision: 1, draft: null };
    expect(applyMemoryDraft(queryClient, older, 'rest').revision).toBe(2);
  });

  it('sends the required idempotency header in the chat mutation scope', async () => {
    queryClient = new QueryClient();
    const incoming = makeChatMemoryDraft({ id: 'draft-requested' });
    let requestKey: string | null = null;
    server.use(
      http.post(`${BASE}/v1/studio/chat-messages/:message_id/memory-draft`, ({ request }) => {
        requestKey = request.headers.get('Idempotency-Key');
        return HttpResponse.json(incoming, { status: 202 });
      }),
    );
    const options = requestMemoryDraftMutationOptions(queryClient, 'chat-1');
    expect(options.mutationKey).toEqual(studioKeys.chat('chat-1'));
    expect(options.scope.id).toBe(studioScopes.chat('chat-1'));
    const result = await options.mutationFn({ messageId: 'message-1', idempotencyKey: 'key-1' });
    options.onSuccess(result);
    expect(requestKey).toBe('key-1');
    expect(queryClient.getQueryData(studioKeys.memoryDraft(incoming.id))).toEqual(incoming);
  });

  it('removes and returns only the cached drafts for the requested chat', () => {
    queryClient = new QueryClient();
    const first = makeChatMemoryDraft({ id: 'draft-1', chat_id: 'chat-1' });
    const other = makeChatMemoryDraft({ id: 'draft-2', chat_id: 'chat-2' });
    queryClient.setQueryData(studioKeys.memoryDraft(first.id), first);
    queryClient.setQueryData(studioKeys.memoryDraft(other.id), other);
    expect(removeMemoryDraftsForChat(queryClient, 'chat-1')).toEqual(['draft-1']);
    expect(queryClient.getQueryData(studioKeys.memoryDraft(first.id))).toBeUndefined();
    expect(queryClient.getQueryData(studioKeys.memoryDraft(other.id))).toEqual(other);
  });

  it('returns only a pending draft for the requested source message', () => {
    queryClient = new QueryClient();
    const matching = makeChatMemoryDraft({
      id: 'draft-matching-pending',
      source_message_id: 'message-1',
      status: 'pending',
    });
    const otherMessage = makeChatMemoryDraft({
      id: 'draft-other-message',
      source_message_id: 'message-2',
      status: 'pending',
    });
    const finished = makeChatMemoryDraft({
      id: 'draft-finished',
      source_message_id: 'message-1',
      status: 'complete',
    });
    queryClient.setQueryData(studioKeys.memoryDraft(matching.id), matching);
    queryClient.setQueryData(studioKeys.memoryDraft(otherMessage.id), otherMessage);
    queryClient.setQueryData(studioKeys.memoryDraft(finished.id), finished);

    expect(pendingMemoryDraftForMessage(queryClient, 'message-1')).toEqual(matching);
    expect(pendingMemoryDraftForMessage(queryClient, 'missing-message')).toBeUndefined();
  });
});
