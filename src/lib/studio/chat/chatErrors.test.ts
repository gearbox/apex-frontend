import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import {
  chatDeleteError,
  chatRenameError,
  chatSendError,
  isMemoryDraftUnavailable,
  replyFailureMessage,
} from './chatErrors';

function api(error: string, status_code: number, issues?: Array<{ path: string; code: string }>) {
  return new ApiRequestError({
    error,
    status_code,
    message: 'private server message',
    ...(issues ? { detail: { issues } } : {}),
  });
}

describe('chat error copy', () => {
  it.each([
    [api('memory_draft_not_found', 404), true],
    [api('chat_not_found', 404), true],
    [api('server_error', 503), false],
    [new Error('network failure'), false],
    [api('not_found', 404), false],
  ])('identifies only unavailable memory drafts', (error, expected) => {
    expect(isMemoryDraftUnavailable(error)).toBe(expected);
  });

  it.each([
    [api('payment_required', 402), 'Not enough tokens.'],
    [
      api('chat_reply_in_progress', 409),
      'Wait for the current reply before sending another question.',
    ],
    [api('chat_full', 409), 'This interview has reached its message limit.'],
    [api('chat_limit_reached', 409), 'This artist has reached the limit of 50 interviews.'],
    [api('idempotency_conflict', 409), 'Your question could not be sent. Please try again.'],
    [api('chat_rate_limited', 429), 'Too many requests. Try again in a little while.'],
    [api('chat_not_found', 404), 'This interview was deleted.'],
    [
      api('document_invalid', 422, [{ path: 'content', code: 'empty_after_normalization' }]),
      'Enter a question before sending.',
    ],
    [
      api('document_invalid', 422, [{ path: 'content', code: 'too_long_after_normalization' }]),
      'Your question is longer than 4,000 characters.',
    ],
    [
      api('document_invalid', 422, [{ path: 'title', code: 'too_long_after_normalization' }]),
      'The title must be 120 characters or fewer.',
    ],
  ])('maps send errors without exposing the API text', (error, expected) => {
    expect(chatSendError(error)).toBe(expected);
  });

  it('maps chat busy and title validation', () => {
    expect(chatDeleteError(api('chat_busy', 409))).toContain('finishing a reply');
    expect(
      chatRenameError(
        api('document_invalid', 422, [{ path: 'title', code: 'too_long_after_normalization' }]),
      ),
    ).toContain('120 characters');
  });

  it.each([
    'llm_unavailable',
    'content_policy_refused',
    'reply_empty',
    'reply_timeout',
    'server_shutdown',
  ])('maps failure %s to a localized message', (code) => {
    expect(replyFailureMessage(code)).not.toContain(code);
    expect(replyFailureMessage(code)).not.toContain('private server message');
  });

  it('uses a safe generic message for open failure codes and hides globally handled errors', () => {
    expect(replyFailureMessage('future_failure')).toBe(
      'The reply could not be written. Your tokens were refunded.',
    );
    expect(chatSendError(api('legal_acceptance_required', 428))).toBe('');
  });
});
