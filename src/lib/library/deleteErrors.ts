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

function holders(detail: unknown): Array<{ kind?: unknown; count?: unknown }> {
  if (typeof detail !== 'object' || detail === null) return [];
  const value = (detail as Record<string, unknown>).holders;
  return Array.isArray(value)
    ? value.filter(
        (holder): holder is { kind?: unknown; count?: unknown } =>
          typeof holder === 'object' && holder !== null,
      )
    : [];
}

function isArtworkHeld(detail: unknown): boolean {
  return holders(detail).some(
    (holder) => holder.kind === 'studio.track_artwork' || holder.kind === 'studio.project_artwork',
  );
}

export function castHeldCount(detail: unknown): number {
  const total = holders(detail).reduce((sum, holder) => {
    if (holder.kind !== 'studio.cast_reference') return sum;
    return typeof holder.count === 'number' && Number.isFinite(holder.count) && holder.count > 0
      ? sum + holder.count
      : sum;
  }, 0);
  return total || 1;
}

export function assetDeleteError(error: unknown, fallback = m.library_delete_error()): string {
  if (error instanceof ApiRequestError && error.error === 'asset_held') {
    if (isArtworkHeld(error.detail)) return m.library_artwork_held();
    if (holders(error.detail).some((holder) => holder.kind === 'studio.cast_reference')) {
      return m.library_cast_held({ count: String(castHeldCount(error.detail)) });
    }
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
