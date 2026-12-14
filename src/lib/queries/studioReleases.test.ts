import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import type { TrackRelease } from './studioReleases';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import {
  createReleaseMutationOptions,
  deleteReleaseMutationOptions,
  patchReleaseMutationOptions,
  reconcileReleases,
  type TrackReleaseList,
} from './studioReleases';

function release(id: string, releasedOn: string | null = null): TrackRelease {
  const now = '2026-06-14T12:00:00Z';
  return {
    id,
    track_id: 'track-a',
    destination: 'soundcloud',
    label: null,
    url: `https://soundcloud.com/artist/${id}`,
    released_on: releasedOn,
    audio: null,
    external_id: null,
    note: null,
    created_at: now,
    updated_at: now,
  };
}

describe('studio release query mutations', () => {
  it('create and patch upsert server responses in contract order', () => {
    const qc = new QueryClient();
    const key = studioKeys.releases('track-a');
    const options = createReleaseMutationOptions(qc, 'track-a');
    options.onSuccess(release('older', '2026-01-01'));
    options.onSuccess(release('newer', '2026-02-01'));
    expect(qc.getQueryData<TrackReleaseList>(key)?.items.map((item) => item.id)).toEqual([
      'newer',
      'older',
    ]);

    const patch = patchReleaseMutationOptions(qc, 'track-a');
    patch.onSuccess(release('older', '2026-03-01'));
    expect(qc.getQueryData<TrackReleaseList>(key)?.items.map((item) => item.id)).toEqual([
      'older',
      'newer',
    ]);
    qc.clear();
  });

  it('invalidates the release and audio queries only after the last release mutation', () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    vi.spyOn(qc, 'isMutating').mockReturnValue(2);
    reconcileReleases(qc, 'track-a');
    expect(invalidate).not.toHaveBeenCalled();

    vi.mocked(qc.isMutating).mockReturnValue(1);
    reconcileReleases(qc, 'track-a');
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.releases('track-a'),
      studioKeys.audio('track-a'),
    ]);
    qc.clear();
  });

  it('delete rolls back a failed optimistic row while a quick delete of another row succeeds', async () => {
    const qc = new QueryClient();
    const key = studioKeys.releases('track-a');
    qc.setQueryData<TrackReleaseList>(key, { items: [release('a'), release('b')] });
    server.use(
      http.delete(`${BASE}/v1/studio/releases/:release_id`, ({ params }) =>
        params.release_id === 'a'
          ? HttpResponse.json(
              { error: 'server_error', message: 'failed', status_code: 500 },
              { status: 500 },
            )
          : new HttpResponse(null, { status: 204 }),
      ),
    );
    const options = deleteReleaseMutationOptions(qc, 'track-a');
    const first = qc.getMutationCache().build(qc, options).execute({ id: 'a' });
    const second = qc.getMutationCache().build(qc, options).execute({ id: 'b' });
    await Promise.allSettled([first, second]);
    expect(qc.getQueryData<TrackReleaseList>(key)?.items.map((item) => item.id)).toEqual(['a']);
    qc.clear();
  });

  it('release writes share the track mutation scope with audio deletes', async () => {
    const qc = new QueryClient();
    const releaseMutation = createReleaseMutationOptions(qc, 'track-a');
    const audioMutation = (await import('./studioTrackAudio')).deleteAudioMutationOptions(
      qc,
      'track-a',
    );
    expect(releaseMutation.mutationKey).toEqual(studioMutationKeys.trackReleases('track-a'));
    expect(releaseMutation.scope?.id).toBe(studioScopes.track('track-a'));
    expect(audioMutation.scope?.id).toBe(releaseMutation.scope?.id);

    const order: string[] = [];
    let releaseFirst!: () => void;
    let requestStarted!: () => void;
    const gate = new Promise<void>((resolve) => (releaseFirst = resolve));
    const started = new Promise<void>((resolve) => (requestStarted = resolve));
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, async () => {
        order.push('release');
        requestStarted();
        await gate;
        return HttpResponse.json(release('created'), { status: 201 });
      }),
      http.delete(`${BASE}/v1/studio/audio/audio-a`, () => {
        order.push('audio-delete');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const first = qc.getMutationCache().build(qc, releaseMutation).execute({
      destination: 'soundcloud',
      url: 'https://soundcloud.com/artist/song',
    });
    await started;
    const second = qc.getMutationCache().build(qc, audioMutation).execute({ id: 'audio-a' });
    await Promise.resolve();
    expect(order).toEqual(['release']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['release', 'audio-delete']);
    qc.clear();
  });
});
