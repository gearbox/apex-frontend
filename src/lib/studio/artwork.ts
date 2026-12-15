import type { components } from '$lib/api/types';

export const ARTWORK_MIN_EDGE = 800;
export const ARTWORK_DISTRIBUTION_EDGE = 3000;
export const ARTWORK_OUTPUT_MAX_EDGE = 3000;
export const SOUNDCLOUD_MAX_BYTES = 2_000_000;
export const ARTWORK_CONTENT_TYPES = ['image/jpeg', 'image/png'] as const;

export type ArtworkFit = 'ok' | 'needs_crop' | 'too_small' | 'unknown';
export type ArtworkIneligibleReason =
  'format_not_accepted' | 'dimensions_unknown' | 'not_square' | 'too_small';
export type ArtworkOwner =
  { kind: 'track'; projectId: string; trackId: string } | { kind: 'project'; projectId: string };
export type ArtworkOut = components['schemas']['ArtworkOut'];

export function artworkFit(input: {
  width?: number | null;
  height?: number | null;
  content_type: string;
}): ArtworkFit {
  const { width, height, content_type } = input;
  if (width == null || height == null || !Number.isFinite(width) || !Number.isFinite(height))
    return 'unknown';
  if (Math.min(width, height) < ARTWORK_MIN_EDGE) return 'too_small';
  if (!ARTWORK_CONTENT_TYPES.includes(content_type as (typeof ARTWORK_CONTENT_TYPES)[number]))
    return 'needs_crop';
  return width === height ? 'ok' : 'needs_crop';
}

export function isDistributionReady(edge: number): boolean {
  return Number.isFinite(edge) && edge >= ARTWORK_DISTRIBUTION_EDGE;
}

/** The saved artwork's server-provided value is authoritative for the card. */
export function artworkChip(artwork: ArtworkOut): 'ready' | 'small' {
  return artwork.distribution_ready ? 'ready' : 'small';
}
