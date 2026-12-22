import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import { libraryKeys } from '$lib/queries/library';
import type { components } from '$lib/api/types';

type AudioPeaks = components['schemas']['AudioPeaksResponse'];
type AudioDetailPeaks = components['schemas']['AudioDetailPeaksResponse'];

export function peaksQueryOptions(assetRef: string) {
  return {
    queryKey: libraryKeys.peaks(assetRef),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        '/v1/library/assets/{asset_ref}/peaks',
        { params: { path: { asset_ref: assetRef }, query: { level: 'overview' } } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data as AudioPeaks;
    },
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: 1,
  };
}

export function detailPeaksChunkQueryOptions(assetRef: string, chunk: number) {
  const fromMs = chunk * 60_000;
  return {
    queryKey: libraryKeys.detailPeaks(assetRef, chunk),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        '/v1/library/assets/{asset_ref}/peaks',
        {
          params: {
            path: { asset_ref: assetRef },
            query: { level: 'detail', from_ms: fromMs, to_ms: fromMs + 60_000 },
          },
        },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data as AudioDetailPeaks;
    },
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: false,
  };
}

/** Fold interleaved [min, max] peak pairs into the number of bars the view can draw. */
export function downsamplePeaks(peaks: readonly number[], bars: number): number[] {
  const count = Math.max(0, Math.floor(bars));
  if (count === 0) return [];
  if (peaks.length === 0) return Array.from({ length: count }, () => 0);

  const sourceBuckets = Math.floor(peaks.length / 2);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor((index * sourceBuckets) / count);
    const end = Math.max(start + 1, Math.floor(((index + 1) * sourceBuckets) / count));
    let peak = 0;
    for (let bucket = start; bucket < Math.min(end, sourceBuckets); bucket += 1) {
      peak = Math.max(peak, Math.abs(peaks[bucket * 2] ?? 0), Math.abs(peaks[bucket * 2 + 1] ?? 0));
    }
    return Math.min(1, peak / 128);
  });
}
