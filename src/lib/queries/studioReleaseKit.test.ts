import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { makeProjectProfile, makeTrack, makeTrackDetail } from '../../mocks/factories/studio';
import { studioKeys } from './studio';
import { renameTrackMutationOptions } from './studioTracks';
import {
  patchTrackTextsMutationOptions,
  setProjectArtworkMutationOptions,
} from './studioReleaseKit';

describe('release kit mutations', () => {
  it('replaces the project and invalidates its track list and cached details only', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const profile = makeProjectProfile({
      library_project_id: 'p1',
      name: 'One',
      release_kind: 'album',
      track_count: 1,
    });
    const track = makeTrack({ id: 't1', library_project_id: 'p1' });
    qc.setQueryData(studioKeys.project('p1'), profile);
    qc.setQueryData(
      studioKeys.project('p2'),
      makeProjectProfile({ library_project_id: 'p2', name: 'Two' }),
    );
    qc.setQueryData(
      studioKeys.track('t1'),
      makeTrackDetail({ id: 't1', library_project_id: 'p1' }),
    );
    qc.setQueryData(
      studioKeys.track('t2'),
      makeTrackDetail({ id: 't2', library_project_id: 'p2' }),
    );
    qc.setQueryData(studioKeys.tracks('p1'), [track]);
    qc.setQueryData(studioKeys.tracks('p2'), [makeTrack({ id: 't2', library_project_id: 'p2' })]);
    server.use(http.put(`${BASE}/v1/studio/projects/p1/artwork`, () => HttpResponse.json(profile)));
    const options = setProjectArtworkMutationOptions(qc, 'p1');
    await options.mutationFn({ assetRef: 'asset' });
    options.onSuccess(profile);
    expect(qc.getQueryData(studioKeys.project('p1'))).toEqual(profile);
    expect(qc.getQueryState(studioKeys.tracks('p1'))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(studioKeys.track('t1'))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(studioKeys.tracks('p2'))?.isInvalidated).toBe(false);
    expect(qc.getQueryState(studioKeys.track('t2'))?.isInvalidated).toBe(false);
    qc.clear();
  });

  it('shares the tracks mutation scope with rename and reconciles after the queued texts write', async () => {
    let releaseRename!: () => void;
    let renameStarted!: () => void;
    const gate = new Promise<void>((resolve) => (releaseRename = resolve));
    const started = new Promise<void>((resolve) => (renameStarted = resolve));
    const requests: string[] = [];
    const renamed = makeTrack({ id: 't1', title: 'Renamed' });
    const patched = makeTrack({ id: 't1', title: 'Renamed', caption: 'Caption' });
    server.use(
      http.patch(`${BASE}/v1/studio/tracks/t1`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        requests.push(Object.keys(body)[0]);
        if (body.title) {
          renameStarted();
          await gate;
          return HttpResponse.json(renamed);
        }
        return HttpResponse.json(patched);
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const track = makeTrack({ id: 't1', library_project_id: 'p1' });
    qc.setQueryData(studioKeys.tracks('p1'), [track]);
    const detail = makeTrackDetail({ id: 't1', library_project_id: 'p1' });
    qc.setQueryData(studioKeys.track('t1'), detail);
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockImplementation(async () => {
      return undefined;
    });
    const rename = renameTrackMutationOptions(qc, 'p1');
    const texts = patchTrackTextsMutationOptions(qc, 'p1');
    expect(texts.scope?.id).toBe(rename.scope?.id);
    const first = qc.getMutationCache().build(qc, rename).execute({ id: 't1', title: 'Renamed' });
    await started;
    const second = qc
      .getMutationCache()
      .build(qc, texts)
      .execute({ trackId: 't1', patch: { caption: 'Caption' } });
    await Promise.resolve();
    expect(requests).toEqual(['title']);
    releaseRename();
    await Promise.all([first, second]);
    expect(requests).toEqual(['title', 'caption']);
    expect(invalidate).toHaveBeenCalledTimes(1); // final queued write reconciles the list
    const mergedDetail = qc.getQueryData<ReturnType<typeof makeTrackDetail>>(
      studioKeys.track('t1'),
    );
    expect(mergedDetail?.current_plan).toBe(detail.current_plan);
    expect(mergedDetail?.current_lyrics).toBe(detail.current_lyrics);
    expect(mergedDetail?.current_audio).toBe(detail.current_audio);
    qc.clear();
  });
});
