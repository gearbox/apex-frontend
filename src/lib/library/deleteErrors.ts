import { ApiRequestError } from '$lib/api/errors';
import * as m from '$paraglide/messages';

function heldCount(detail: unknown): number {
  if (typeof detail !== 'object' || detail === null) return 1;
  const holders = (detail as Record<string, unknown>).holders;
  if (!Array.isArray(holders)) return 1;
  const total = holders.reduce((sum, holder) => {
    if (typeof holder !== 'object' || holder === null) return sum;
    const count = (holder as Record<string, unknown>).count;
    return typeof count === 'number' && Number.isFinite(count) && count > 0 ? sum + count : sum;
  }, 0);
  return total || 1;
}

function isArtworkHeld(detail: unknown): boolean {
  if (typeof detail !== 'object' || detail === null) return false;
  const holders = (detail as Record<string, unknown>).holders;
  if (!Array.isArray(holders)) return false;
  return holders.some((holder) => {
    if (typeof holder !== 'object' || holder === null) return false;
    const kind = (holder as Record<string, unknown>).kind;
    return (
      kind === 'studio.track_artwork' ||
      kind === 'studio.project_artwork' ||
      kind === 'studio_track_artwork' ||
      kind === 'studio_project_artwork'
    );
  });
}

export function assetDeleteError(error: unknown, fallback = m.library_delete_error()): string {
  if (error instanceof ApiRequestError && error.error === 'asset_held') {
    if (isArtworkHeld(error.detail)) return m.library_artwork_held();
    return m.library_asset_held({ count: String(heldCount(error.detail)) });
  }
  return fallback;
}

/** Number of failed assets whose bulk operation failed because they are held by studio audio. */
export function bulkHeldCount(error: unknown): number {
  if (!(error instanceof ApiRequestError) || error.error !== 'bulk_partial_failure') return 0;
  const extra = typeof error.extra === 'object' && error.extra !== null ? error.extra : {};
  const failedErrors = (extra as Record<string, unknown>).failed_errors;
  if (typeof failedErrors !== 'object' || failedErrors === null) return 0;
  return Object.values(failedErrors).filter((code) => code === 'asset_held').length;
}
