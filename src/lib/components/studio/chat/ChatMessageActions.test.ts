import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeChatMemoryDraft, makeChatMessage } from '../../../../mocks/factories/chat';
import { makeUserProfile } from '../../../../mocks/factories/user';
import {
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
} from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import ChatMessageActions from './ChatMessageActions.svelte';

const identity = {
  messageId: 'message-actions',
  chatId: 'chat-actions',
  artistId: 'artist-actions',
};

function login() {
  const user = makeUserProfile({ id: 'chat-message-actions-user' });
  setAuth(
    { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
    user,
  );
  return user;
}

function renderActions() {
  return render(ChatMessageActions, {
    props: {
      message: makeChatMessage({ id: identity.messageId, chat_id: identity.chatId }),
      artistId: identity.artistId,
      artistName: 'Mira Vale',
      textRootId: 'message-actions-text',
    },
  });
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearAllMemoryDraftFlowsForTesting();
});

describe('ChatMessageActions', () => {
  it('does not create a memory draft flow while rendering menu items', () => {
    const user = login();
    renderActions();
    expect(findFlow(user.id, identity.messageId)).toBeUndefined();
  });

  it('returns focus to the trigger when the menu closes', async () => {
    login();
    renderActions();
    const trigger = screen.getByRole('button', { name: 'Message actions' });
    await fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    await fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps Save as memory enabled after a manual save', async () => {
    const user = login();
    const flow = getMemoryDraftFlow(user.id, identity);
    flow.adoptDraft(
      makeChatMemoryDraft({
        id: 'draft-actions',
        chat_id: identity.chatId,
        source_message_id: identity.messageId,
        status: 'complete',
        draft: { title: 'Draft title', body: 'Draft body', themes: [], imagery: [] },
      }),
    );
    flow.openManual({ content: 'A written memory' });
    await flow.saveManual(flow.manualForm!.toPayload(), { create: async () => undefined });
    renderActions();

    await fireEvent.click(screen.getByRole('button', { name: 'Message actions' }));
    const saveAsMemory = screen.getByRole('menuitem', { name: 'Save as memory' });
    expect(saveAsMemory.getAttribute('aria-disabled')).not.toBe('true');
    expect((saveAsMemory as HTMLButtonElement).disabled).toBe(false);
  });
});
