import { describe, expect, it, vi } from 'vitest';
import { createMemoryActivityStore } from '$lib/activity/activityStore';
import { makeChatMemoryDraft } from '../../mocks/factories/chat';
import { announceTerminalMemoryDraft } from './memoryDraftAnnouncer';

function deps(visible: string | null) {
  return {
    activity: createMemoryActivityStore(),
    toast: vi.fn(),
    userId: 'user-1',
    visibleDraft: () => visible,
    resolveChat: vi.fn().mockResolvedValue({ artistId: 'artist-1', artistName: 'Artist' }),
    isSessionCurrent: () => true,
  };
}

describe('memory draft announcements', () => {
  it('records a visible completed draft without showing a toast', async () => {
    const draft = makeChatMemoryDraft({ id: 'draft-visible', status: 'complete' });
    const handlers = deps(draft.id);
    await announceTerminalMemoryDraft(draft, handlers);
    expect(handlers.activity.list('user-1')).toMatchObject([
      { kind: 'memory_draft', draftId: draft.id, read: true, status: 'succeeded' },
    ]);
    expect(handlers.toast).not.toHaveBeenCalled();
  });

  it('announces an off-screen draft once with a deep link', async () => {
    const draft = makeChatMemoryDraft({ id: 'draft-background', status: 'complete' });
    const handlers = deps(null);
    await announceTerminalMemoryDraft(draft, handlers);
    await announceTerminalMemoryDraft(draft, handlers);
    expect(handlers.activity.list('user-1')).toMatchObject([
      { kind: 'memory_draft', draftId: draft.id, read: false },
    ]);
    expect(handlers.toast).toHaveBeenCalledTimes(1);
    expect(handlers.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        action: expect.objectContaining({
          href: expect.stringContaining(`?memory_draft=${draft.id}`),
        }),
      }),
    );
  });

  it('keeps an unresolved notice unlinked and describes a refunded failure', async () => {
    const draft = makeChatMemoryDraft({ id: 'draft-failed', status: 'failed' });
    const handlers = { ...deps(null), resolveChat: vi.fn().mockResolvedValue(null) };
    await announceTerminalMemoryDraft(draft, handlers);
    expect(handlers.activity.list('user-1')).toMatchObject([
      { kind: 'memory_draft', artistId: '', status: 'failed' },
    ]);
    expect(handlers.toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', message: expect.stringContaining('Refunded') }),
    );
    expect(handlers.toast).toHaveBeenCalledWith(
      expect.not.objectContaining({ action: expect.anything() }),
    );
  });
});
