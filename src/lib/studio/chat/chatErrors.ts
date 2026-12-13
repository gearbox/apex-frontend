import { ApiRequestError } from '$lib/api/errors';
import { isHandledGlobally } from '$lib/studio/formErrors';
import * as m from '$paraglide/messages';

function apiError(error: unknown): ApiRequestError | undefined {
  return error instanceof ApiRequestError ? error : undefined;
}

export function isNotEnoughTokens(error: unknown): boolean {
  return apiError(error)?.status_code === 402;
}

export function isDraftInProgress(error: unknown): boolean {
  const api = apiError(error);
  return api?.status_code === 409 && api.error === 'memory_draft_in_progress';
}

export function isMemoryDraftUnavailable(error: unknown): boolean {
  const api = apiError(error);
  return (
    api?.status_code === 404 &&
    (api.error === 'memory_draft_not_found' || api.error === 'chat_not_found')
  );
}

function issueCode(error: ApiRequestError, path: string): string | undefined {
  const detail = error.detail;
  if (!detail || typeof detail !== 'object' || !('issues' in detail)) return undefined;
  const issues = (detail as { issues?: unknown }).issues;
  if (!Array.isArray(issues)) return undefined;
  const issue = issues.find(
    (entry) => entry && typeof entry === 'object' && (entry as { path?: unknown }).path === path,
  );
  return issue && typeof (issue as { code?: unknown }).code === 'string'
    ? (issue as { code: string }).code
    : undefined;
}

export function chatSendError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const api = apiError(error);
  if (!api) return m.studio_chat_send_error();
  if (isNotEnoughTokens(error)) return m.studio_chat_not_enough_tokens();
  if (api.status_code === 409) {
    if (api.error === 'chat_reply_in_progress') return m.studio_chat_reply_in_progress();
    if (api.error === 'chat_full') return m.studio_chat_full();
    if (api.error === 'chat_limit_reached') return m.studio_chat_limit_reached();
    if (api.error === 'idempotency_conflict') return m.studio_chat_send_error();
  }
  if (api.status_code === 429 && api.error === 'chat_rate_limited')
    return m.studio_chat_rate_limited();
  if (api.status_code === 404 && api.error === 'chat_not_found') return m.studio_chat_deleted();
  if (api.status_code === 422 && api.error === 'document_invalid') {
    switch (issueCode(api, 'content')) {
      case 'empty_after_normalization':
        return m.studio_chat_empty_message();
      case 'too_long_after_normalization':
        return m.studio_chat_message_too_long();
    }
    switch (issueCode(api, 'title')) {
      case 'empty_after_normalization':
        return m.studio_chat_title_invalid();
      case 'too_long_after_normalization':
        return m.studio_chat_title_too_long();
    }
  }
  return m.studio_chat_send_error();
}

export function chatDeleteError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const api = apiError(error);
  if (api?.status_code === 409 && api.error === 'chat_busy') return m.studio_chat_busy();
  return m.studio_chat_delete_error();
}

export const DRAFT_LINK_ISSUES = [
  'draft_not_found',
  'draft_not_complete',
  'draft_other_artist',
] as const;

export function memoryDraftRequestError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const api = apiError(error);
  if (!api) return m.studio_chat_draft_error();
  if (api.status_code === 402) return m.studio_chat_not_enough_tokens();
  if (api.status_code === 429 && api.error === 'chat_rate_limited')
    return m.studio_chat_rate_limited();
  if (api.status_code === 409 && api.error === 'memory_draft_in_progress')
    return m.studio_chat_draft_in_progress();
  if (api.status_code === 422 && api.error === 'message_not_complete')
    return m.studio_chat_message_not_complete();
  if (
    api.status_code === 404 &&
    (api.error === 'message_not_found' || api.error === 'chat_not_found')
  )
    return m.studio_chat_deleted();
  return m.studio_chat_draft_error();
}

export function memoryDraftFailureMessage(code: string | null): string {
  return code === 'memory_draft_invalid'
    ? m.studio_chat_draft_failed_invalid()
    : replyFailureMessage(code);
}

export function isDraftLinkError(error: unknown): boolean {
  const api = apiError(error);
  if (api?.status_code !== 422 || api.error !== 'document_invalid') return false;
  const detail = api.detail;
  if (!detail || typeof detail !== 'object' || !('issues' in detail)) return false;
  const issues = (detail as { issues?: unknown }).issues;
  if (!Array.isArray(issues)) return false;
  return issues.some(
    (issue) =>
      issue &&
      typeof issue === 'object' &&
      (issue as { path?: unknown }).path === 'from_draft_id' &&
      (DRAFT_LINK_ISSUES as readonly unknown[]).includes((issue as { code?: unknown }).code),
  );
}

export function chatRenameError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const api = apiError(error);
  if (api?.status_code === 422 && api.error === 'document_invalid') {
    return issueCode(api, 'title') === 'too_long_after_normalization'
      ? m.studio_chat_title_too_long()
      : m.studio_chat_title_invalid();
  }
  return m.studio_chat_rename_error();
}

export function replyFailureMessage(code: string | null): string {
  switch (code) {
    case 'llm_unavailable':
      return m.studio_chat_failure_llm_unavailable();
    case 'content_policy_refused':
      return m.studio_chat_failure_content_policy_refused();
    case 'reply_empty':
      return m.studio_chat_failure_reply_empty();
    case 'reply_timeout':
      return m.studio_chat_failure_reply_timeout();
    case 'server_shutdown':
      return m.studio_chat_failure_server_shutdown();
    default:
      return m.studio_chat_failure_unknown();
  }
}
