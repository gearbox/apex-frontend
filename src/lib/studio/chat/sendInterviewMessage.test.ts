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
    expect(sendMessage).toHaveBeenCalledWith(
      'chat-1',
      {
        client_message_id: 'idempotency-1',
        content: 'Why did you leave?',
      },
      { createdChat: true },
    );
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

  it('creates once even when the UI read pending.chatId before creation', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'early-read-id' });
    const composer = getInterviewComposer('u', 'new:a');
    composer.setText('same question');
    const chat = makeChat({ id: 'chat-once' });
    let resolveCreate!: (chat: ReturnType<typeof makeChat>) => void;
    const createChat = vi.fn(
      () => new Promise<ReturnType<typeof makeChat>>((resolve) => (resolveCreate = resolve)),
    );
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
    const firstAttempt = sendInterviewMessage(composer, deps);
    expect(composer.pending?.chatId).toBeNull();
    resolveCreate(chat);
    await firstAttempt;
    await sendInterviewMessage(composer, deps);
    expect(createChat).toHaveBeenCalledOnce();
    expect(
      sendMessage.mock.calls.map(([id, body, options]) => [id, body.client_message_id, options]),
    ).toEqual([
      ['chat-once', 'early-read-id', { createdChat: true }],
      ['chat-once', 'early-read-id', { createdChat: true }],
    ]);
  });

  it('passes createdChat explicitly to sendMessage', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'created-flag' });
    const composer = getInterviewComposer('u', 'new:a');
    composer.setText('question');
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    await sendInterviewMessage(composer, {
      artistId: 'a',
      createChat: vi.fn().mockResolvedValue(makeChat({ id: 'chat-flag' })),
      sendMessage,
      onChatCreated: vi.fn(),
      isCurrent: () => true,
      notify: vi.fn(),
    });
    expect(sendMessage.mock.calls[0]?.[2]).toEqual({ createdChat: true });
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

  it('a 402 sets needsTopUp; any other error clears it', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'top-up-flag' });
    const composer = getInterviewComposer('u', 'chat-top-up-flag');
    const deps = {
      artistId: 'a',
      chatId: 'chat-top-up-flag',
      createChat: vi.fn(),
      sendMessage: vi
        .fn()
        .mockRejectedValueOnce(error(402, 'payment_required'))
        .mockRejectedValueOnce(error(500, 'internal_error')),
      onChatCreated: vi.fn(),
      isCurrent: () => true,
      notify: vi.fn(),
    };
    composer.setText('first question');
    await sendInterviewMessage(composer, deps);
    expect(composer.needsTopUp).toBe(true);

    composer.setText('second question');
    await sendInterviewMessage(composer, deps);
    expect(composer.needsTopUp).toBe(false);
  });
});
