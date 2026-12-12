import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { makeChatMemoryDraft } from '../../../mocks/factories/chat';
import { studioKeys } from '$lib/queries/studio';
import {
  clearAllMemoryDraftFlowsForTesting,
  getMemoryDraftFlow,
} from './chatMemoryDraftFlows.svelte';
import { createMemoryDraftEventSink } from './memoryDraftEventSink';

const identity = { messageId: 'message-1', chatId: 'chat-1', artistId: 'artist-1' };

afterEach(clearAllMemoryDraftFlowsForTesting);

describe('memory draft event sink', () => {
  it('attaches a waiting flow and notifies an uncached terminal draft once', async () => {
    const queryClient = new QueryClient();
    const completed = makeChatMemoryDraft({
      status: 'complete',
      revision: 2,
      draft: { title: 'Title', body: 'Body', themes: [], imagery: [] },
    });
    const notify = vi.fn();
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.phase = 'waiting';
    const sink = createMemoryDraftEventSink({
      queryClient,
      userId: 'user-1',
      fetchDraft: vi.fn().mockResolvedValue(completed),
      notify,
    });
    sink.start();
    sink.updated({
      draft_id: completed.id,
      chat_id: completed.chat_id,
      source_message_id: identity.messageId,
      status: 'complete',
      revision: 2,
    });
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(flow.draftId).toBe(completed.id);
    expect(flow.phase).toBe('drafting');
    sink.updated({
      draft_id: completed.id,
      chat_id: completed.chat_id,
      source_message_id: identity.messageId,
      status: 'complete',
      revision: 2,
    });
    expect(notify).toHaveBeenCalledTimes(1);
    sink.dispose();
    queryClient.clear();
  });

  it('notifies a cached pending-to-terminal transition seen by reconciliation', async () => {
    const queryClient = new QueryClient();
    const pending = makeChatMemoryDraft({ id: 'draft-pending', status: 'pending', revision: 1 });
    const completed = {
      ...pending,
      status: 'complete' as const,
      revision: 2,
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    };
    queryClient.setQueryData(studioKeys.memoryDraft(pending.id), pending);
    const notify = vi.fn();
    const fetchDraft = vi.fn().mockResolvedValue(completed);
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft, notify });
    sink.start();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    await sink.reconcile();
    expect(fetchDraft).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(studioKeys.memoryDraft(pending.id))).toMatchObject({
      status: 'complete',
      revision: 2,
    });
    sink.dispose();
    queryClient.clear();
  });

  it('fetches only when an event revision is newer than the cached draft', async () => {
    const queryClient = new QueryClient();
    const cached = makeChatMemoryDraft({
      id: 'draft-known',
      status: 'complete',
      revision: 4,
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    });
    queryClient.setQueryData(studioKeys.memoryDraft(cached.id), cached);
    const fetchDraft = vi.fn().mockResolvedValue({ ...cached, revision: 5 });
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft });
    sink.start();
    sink.updated({ ...cached, draft_id: cached.id, revision: 4 });
    expect(fetchDraft).not.toHaveBeenCalled();
    sink.updated({ ...cached, draft_id: cached.id, revision: 5 });
    await vi.waitFor(() => expect(fetchDraft).toHaveBeenCalledTimes(1));
    sink.dispose();
    queryClient.clear();
  });
});
