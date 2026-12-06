import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import { makeChat } from '../../../mocks/factories/chat';
import {
  clearAllInterviewComposersForTesting,
  getInterviewComposer,
} from './interviewComposer.svelte';
import { sendInterviewMessage } from './sendInterviewMessage';

afterEach(() => {
  clearAllInterviewComposersForTesting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function error(status: number, code: string) {
  return new ApiRequestError({ error: code, status_code: status, message: 'server text' });
}

describe('sendInterviewMessage', () => {
  it('creates one chat titled from the first question, then sends the normalized snapshot', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'idempotency-1' });
    const composer = getInterviewComposer('u', 'new:a');
    composer.setText('  Why did you leave?  ');
    const chat = makeChat({ id: 'chat-1', title: 'Why did you leave?' });
    const createChat = vi.fn().mockResolvedValue(chat);
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const onChatCreated = vi.fn();
    await sendInterviewMessage(composer, {
      artistId: 'a',
      createChat,
      sendMessage,
      onChatCreated,
      isCurrent: () => true,
      notify: vi.fn(),
    });
    expect(createChat).toHaveBeenCalledOnce();
    expect(createChat).toHaveBeenCalledWith('Why did you leave?');
    expect(sendMessage).toHaveBeenCalledWith('chat-1', {
      client_message_id: 'idempotency-1',
      content: 'Why did you leave?',
    });
    expect(composer.text).toBe('');
    expect(onChatCreated).toHaveBeenCalledWith(chat);
  });

  it('retry reuses the client id and chat id after a failed message post', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'retry-id' });
    const composer = getInterviewComposer('u', 'new:a');
    composer.setText('same question');
    const createChat = vi.fn().mockResolvedValue(makeChat({ id: 'chat-1' }));
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const deps = {
      artistId: 'a',
      createChat,
      sendMessage,
      onChatCreated: vi.fn(),
      isCurrent: () => true,
      notify: vi.fn(),
    };
    await sendInterviewMessage(composer, deps);
    await sendInterviewMessage(composer, deps);
    expect(createChat).toHaveBeenCalledOnce();
    expect(sendMessage.mock.calls.map(([id, body]) => [id, body.client_message_id])).toEqual([
      ['chat-1', 'retry-id'],
      ['chat-1', 'retry-id'],
    ]);
  });

  it('editing after a failed send starts a new user action', async () => {
    vi.stubGlobal('crypto', {
      randomUUID: vi.fn().mockReturnValueOnce('first').mockReturnValueOnce('second'),
    });
    const composer = getInterviewComposer('u', 'chat-1');
    composer.setText('first');
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const deps = {
      artistId: 'a',
      chatId: 'chat-1',
      createChat: vi.fn(),
      sendMessage: (id: string, body: { client_message_id: string; content: string }) =>
        sendMessage(id, body),
      onChatCreated: vi.fn(),
      isCurrent: () => true,
      notify: vi.fn(),
    };
    await sendInterviewMessage(composer, deps);
    composer.setText('edited');
    await sendInterviewMessage(composer, deps);
    expect(sendMessage.mock.calls.map(([, body]) => body.client_message_id)).toEqual([
      'first',
      'second',
    ]);
  });

  it('a late failure only notifies and does not write error text into another view', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'late' });
    const composer = getInterviewComposer('u', 'chat-1');
    composer.setText('question');
    const notify = vi.fn();
    await sendInterviewMessage(composer, {
      artistId: 'a',
      chatId: 'chat-1',
      createChat: vi.fn(),
      sendMessage: vi.fn().mockRejectedValue(error(402, 'payment_required')),
      onChatCreated: vi.fn(),
      isCurrent: () => false,
      notify,
      chatTitle: 'A chat',
    });
    expect(composer.error).toBe('');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('A chat'));
  });
});
