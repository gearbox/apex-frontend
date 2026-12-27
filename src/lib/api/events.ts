import type { components } from '$lib/api/types';

type JobStatus = components['schemas']['JobStatus'];
type GpuSessionStatus = components['schemas']['GpuSessionStatus'];
type DeploymentStatus = components['schemas']['DeploymentStatus'];
type ModelType = components['schemas']['ModelType'];
type OperationResponse = components['schemas']['OperationResponse'];
type StudioRunKind = components['schemas']['StudioRunKind'];
type StudioRunStatus = components['schemas']['StudioRunStatus'];
type StudioRunStage = components['schemas']['StudioRunStage'];
type SunoGenerationStatus = components['schemas']['SunoGenerationStatus'];
type SunoSongStatus = components['schemas']['SunoSongStatus'];
type SunoGenerationErrorCode = components['schemas']['SunoGenerationErrorCode'];

const SUNO_GENERATION_STATUSES: ReadonlySet<string> = new Set([
  'queued',
  'submitted',
  'succeeded',
  'failed',
]);
const SUNO_SONG_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'streaming',
  'complete',
  'error',
]);
const SUNO_GENERATION_ERROR_CODES: ReadonlySet<string> = new Set([
  'suno_insufficient_credits',
  'suno_feature_not_on_plan',
  'suno_model_not_allowed',
  'suno_voice_not_found',
  'suno_voice_not_ready',
  'suno_request_refused',
  'suno_rate_limited',
  'suno_unavailable',
  'suno_reauth_required',
  'suno_not_connected',
  'suno_scope_required',
  'suno_generation_failed',
  'suno_generation_timeout',
  'internal_error',
]);

/* ─── SSE Event Names ─── */
export const SSE_EVENTS = {
  JOB_STATUS: 'job.status_changed',
  JOB_PROGRESS: 'job.progress',
  BALANCE_UPDATED: 'balance.updated',
  SYSTEM_NOTIFICATION: 'system.notification',
  GPU_SESSION_STATUS: 'gpu_session.status_changed',
  GPU_SESSION_DEPLOYMENT_STATUS: 'gpu_session.deployment_status_changed',
  GPU_SESSION_OPERATION_UPDATED: 'gpu_session.operation_updated',
  GPU_SESSION_CREDIT_WARNING: 'gpu_session.credit_warning',
  STUDIO_RUN_UPDATED: 'studio.run.updated',
  STUDIO_SUNO_GENERATION_UPDATED: 'studio.suno_generation.updated',
  STUDIO_CHAT_DELTA: 'studio.chat.delta',
  STUDIO_CHAT_MESSAGE_UPDATED: 'studio.chat.message.updated',
  STUDIO_MEMORY_DRAFT_UPDATED: 'studio.memory_draft.updated',
} as const;

/* ─── Payload Interfaces ─── */
export interface JobStatusPayload {
  job_id: string;
  status: JobStatus;
  previous_status: string;
  generation_type: string;
  provider: string;
}

export interface JobProgressPayload {
  job_id: string;
  progress_pct: number;
  generation_type: string;
}

export interface BalanceUpdatedPayload {
  account_id: string;
  balance: number;
  delta: number;
  transaction_type: string;
}

/**
 * The backend's transaction_type enum is open — new values can ship without a
 * FE release. Only reference this where behavior genuinely branches (toast
 * copy, reconciliation triggers); unknown values must still update the
 * balance silently rather than being rejected by the payload guard.
 */
export const KNOWN_TRANSACTION_TYPES = {
  DEBIT: 'debit',
  CREDIT: 'credit',
  REFUND: 'refund',
  ADMIN_ADJUSTMENT: 'admin_adjustment',
  TOPUP: 'topup',
  SIGNUP_BONUS: 'signup_bonus',
} as const;

export type SystemNotificationLevel = 'info' | 'warning' | 'critical';

export interface SystemNotificationPayload {
  level: SystemNotificationLevel;
  title: string;
  message: string;
  expires_at: string | null;
}

export interface GpuSessionStatusPayload {
  session_id: string;
  status: GpuSessionStatus;
  previous_status: GpuSessionStatus | 'none';
  tunnel_hostname: string | null;
  error_message: string | null;
  reason: string | null;
}

export interface GpuDeploymentStatusPayload {
  deployment_id: string;
  session_id: string;
  model_type: ModelType;
  status: DeploymentStatus;
  pending_restart: boolean;
  routing_suspended: boolean;
  operation_id: string | null;
  error_message: string | null;
}

export interface GpuSessionCreditWarningPayload {
  session_id: string;
  level: 'info' | 'warning' | 'critical';
  minutes_remaining: number;
  terminate_at: string | null;
  balance: number;
}

export interface StudioRunUpdatedPayload {
  run_id: string;
  track_id: string;
  kind: StudioRunKind;
  status: StudioRunStatus;
  stage: StudioRunStage | null;
  revision: number;
  error_code: string | null;
}

export interface SunoGenerationUpdatedPayload {
  generation_id: string;
  track_id: string;
  status: SunoGenerationStatus;
  revision: number;
  error_code: SunoGenerationErrorCode | null;
  songs: Array<{ id: string; status: SunoSongStatus }>;
}

export interface StudioChatDeltaPayload {
  chat_id: string;
  message_id: string;
  seq: number;
  text: string;
}

export interface StudioChatMessageUpdatedPayload {
  chat_id: string;
  message_id: string;
  status: 'pending' | 'complete' | 'failed';
  revision: number;
}

export interface StudioMemoryDraftUpdatedPayload {
  draft_id: string;
  chat_id: string;
  source_message_id: string;
  status: 'pending' | 'complete' | 'failed';
  revision: number;
}

/* ─── Type Guards ─── */
export function isJobStatusPayload(data: unknown): data is JobStatusPayload {
  return (
    typeof data === 'object' &&
    data !== null &&
    'job_id' in data &&
    'status' in data &&
    'previous_status' in data
  );
}

export function isJobProgressPayload(data: unknown): data is JobProgressPayload {
  return typeof data === 'object' && data !== null && 'job_id' in data && 'progress_pct' in data;
}

export function isBalanceUpdatedPayload(data: unknown): data is BalanceUpdatedPayload {
  if (typeof data !== 'object' || data === null) return false;
  const payload = data as Record<string, unknown>;
  return (
    typeof payload.account_id === 'string' &&
    typeof payload.balance === 'number' &&
    typeof payload.delta === 'number' &&
    typeof payload.transaction_type === 'string'
  );
}

export function isSystemNotificationPayload(data: unknown): data is SystemNotificationPayload {
  return (
    typeof data === 'object' &&
    data !== null &&
    'level' in data &&
    'title' in data &&
    'message' in data
  );
}

export function isGpuSessionStatusPayload(data: unknown): data is GpuSessionStatusPayload {
  if (!isRecord(data)) return false;
  return (
    typeof data.session_id === 'string' &&
    typeof data.status === 'string' &&
    typeof data.previous_status === 'string' &&
    isNullableString(data.tunnel_hostname) &&
    isNullableString(data.error_message) &&
    isNullableString(data.reason)
  );
}

export function isGpuDeploymentStatusPayload(data: unknown): data is GpuDeploymentStatusPayload {
  if (!isRecord(data)) return false;
  return (
    typeof data.deployment_id === 'string' &&
    typeof data.session_id === 'string' &&
    typeof data.model_type === 'string' &&
    typeof data.status === 'string' &&
    typeof data.pending_restart === 'boolean' &&
    typeof data.routing_suspended === 'boolean' &&
    isNullableString(data.operation_id) &&
    isNullableString(data.error_message)
  );
}

/** The server event is a full public OperationResponse, without a parallel FE schema. */
export function isOperationResponse(data: unknown): data is OperationResponse {
  if (!isRecord(data)) return false;
  return (
    typeof data.id === 'string' &&
    typeof data.session_id === 'string' &&
    isNullableString(data.deployment_id) &&
    typeof data.kind === 'string' &&
    typeof data.status === 'string' &&
    isNullableString(data.phase) &&
    typeof data.revision === 'number' &&
    isNullableObject(data.target) &&
    isNullableObject(data.progress) &&
    isNullableString(data.message) &&
    isNullableObject(data.error) &&
    isNullableString(data.started_at) &&
    typeof data.updated_at === 'string' &&
    isNullableString(data.finished_at)
  );
}

export function isGpuSessionCreditWarningPayload(d: unknown): d is GpuSessionCreditWarningPayload {
  return (
    typeof d === 'object' &&
    d !== null &&
    'session_id' in d &&
    'level' in d &&
    'minutes_remaining' in d &&
    'balance' in d
  );
}

export function isStudioRunUpdatedPayload(data: unknown): data is StudioRunUpdatedPayload {
  if (!isRecord(data)) return false;
  const kinds: readonly string[] = ['plan', 'lyrics', 'revise_lyrics'];
  const statuses: readonly string[] = ['queued', 'running', 'succeeded', 'failed', 'cancelled'];
  const stages: readonly string[] = ['context', 'drafting', 'validating', 'revising', 'saving'];
  return (
    typeof data.run_id === 'string' &&
    data.run_id.length > 0 &&
    typeof data.track_id === 'string' &&
    data.track_id.length > 0 &&
    typeof data.kind === 'string' &&
    kinds.includes(data.kind) &&
    typeof data.status === 'string' &&
    statuses.includes(data.status) &&
    (data.stage === null || (typeof data.stage === 'string' && stages.includes(data.stage))) &&
    typeof data.revision === 'number' &&
    Number.isInteger(data.revision) &&
    data.revision > 0 &&
    isNullableString(data.error_code)
  );
}

export function isSunoGenerationUpdatedPayload(
  data: unknown,
): data is SunoGenerationUpdatedPayload {
  if (!isRecord(data)) return false;
  return (
    typeof data.generation_id === 'string' &&
    data.generation_id.length > 0 &&
    typeof data.track_id === 'string' &&
    data.track_id.length > 0 &&
    typeof data.status === 'string' &&
    SUNO_GENERATION_STATUSES.has(data.status) &&
    typeof data.revision === 'number' &&
    Number.isInteger(data.revision) &&
    data.revision > 0 &&
    (data.error_code === null ||
      (typeof data.error_code === 'string' && SUNO_GENERATION_ERROR_CODES.has(data.error_code))) &&
    Array.isArray(data.songs) &&
    data.songs.every(
      (song: unknown) =>
        isRecord(song) &&
        typeof song.id === 'string' &&
        song.id.length > 0 &&
        typeof song.status === 'string' &&
        SUNO_SONG_STATUSES.has(song.status),
    )
  );
}

export function isStudioChatDeltaPayload(data: unknown): data is StudioChatDeltaPayload {
  if (!isRecord(data)) return false;
  return (
    typeof data.chat_id === 'string' &&
    data.chat_id.length > 0 &&
    typeof data.message_id === 'string' &&
    data.message_id.length > 0 &&
    typeof data.seq === 'number' &&
    Number.isInteger(data.seq) &&
    data.seq >= 1 &&
    typeof data.text === 'string'
  );
}

export function isStudioChatMessageUpdatedPayload(
  data: unknown,
): data is StudioChatMessageUpdatedPayload {
  if (!isRecord(data)) return false;
  return (
    typeof data.chat_id === 'string' &&
    data.chat_id.length > 0 &&
    typeof data.message_id === 'string' &&
    data.message_id.length > 0 &&
    (data.status === 'pending' || data.status === 'complete' || data.status === 'failed') &&
    typeof data.revision === 'number' &&
    Number.isInteger(data.revision) &&
    data.revision >= 1
  );
}

export function isStudioMemoryDraftUpdatedPayload(
  data: unknown,
): data is StudioMemoryDraftUpdatedPayload {
  if (!isRecord(data)) return false;
  return (
    typeof data.draft_id === 'string' &&
    data.draft_id.length > 0 &&
    typeof data.chat_id === 'string' &&
    data.chat_id.length > 0 &&
    typeof data.source_message_id === 'string' &&
    data.source_message_id.length > 0 &&
    (data.status === 'pending' || data.status === 'complete' || data.status === 'failed') &&
    typeof data.revision === 'number' &&
    Number.isInteger(data.revision) &&
    data.revision >= 1
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableObject(value: unknown): value is Record<string, unknown> | null {
  return value === null || isRecord(value);
}
