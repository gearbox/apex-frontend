import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { makeTrackAudio } from '../../mocks/factories/studio';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import { createVersionMutationOptions } from './studioVersions';
import { libraryKeys } from './library';
import {
  attachAudioMutationOptions,
  deleteAudioMutationOptions,
  markCurrentAudio,
  patchAudioMutationOptions,
  reconcileTrackAudio,
  removeAudio,
  setCurrentAudioMutationOptions,
  upsertAudio,
} from './studioTrackAudio';
import type { AudioPage, TrackAudio } from './studioTrackAudio';
import type { InfiniteData } from '@tanstack/svelte-query';

function audio(id: string, version: number, current = false): TrackAudio {
  return makeTrackAudio({ id, version_number: version, is_current: current });
}

function pages(): InfiniteData<AudioPage> {
  return {
    pages: [
      { items: [audio('one', 1), audio('two', 2)], limit: 2, has_more: true, next_cursor: 'next' },
      { items: [audio('three', 3)], limit: 2, has_more: false, next_cursor: null },
    ],
    pageParams: [null, 'next'],
  };
}

describe('track audio cache merges', () => {
  it('upserts without replacing untouched pages, removes, and marks a current version', () => {
    const before = pages();
    const patched = upsertAudio(before, audio('one', 1, true), { prepend: false })!;
    expect(patched.pages[0].items[0].is_current).toBe(true);
    expect(patched.pages[1]).toEqual(before.pages[1]);

    const prepended = upsertAudio(before, audio('new', 4), { prepend: true })!;
    expect(prepended.pages[0].items.map((item) => item.id)).toEqual(['new', 'one', 'two']);
    expect(prepended.pages[1]).toEqual(before.pages[1]);
    expect(removeAudio(before, 'two')?.pages[1]).toEqual(before.pages[1]);
    expect(
      markCurrentAudio(before, 'three')
        ?.pages.flatMap((page) => page.items)
        .filter((item) => item.is_current)
        .map((item) => item.id),
    ).toEqual(['three']);
    expect(
      markCurrentAudio(before, null)
        ?.pages.flatMap((page) => page.items)
        .some((item) => item.is_current),
    ).toBe(false);
  });

  it('patch keeps page 2 intact and updates the matching row in page 1', () => {
    const qc = new QueryClient();
    const before = pages();
    qc.setQueryData(studioKeys.audio('track-a'), before);
    const options = patchAudioMutationOptions(qc, 'track-a');
    options.onSuccess(makeTrackAudio({ id: 'one', label: 'Renamed' }));
    const result = qc.getQueryData<InfiniteData<AudioPage>>(studioKeys.audio('track-a'))!;
    expect(result.pages[0].items[0].label).toBe('Renamed');
    expect(result.pages[1]).toEqual(before.pages[1]);
    qc.clear();
  });
});

describe('track audio mutations', () => {
  it('attach invalidates library metadata', () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const options = attachAudioMutationOptions(qc, 'track-a');

    options.onSuccess(audio('audio-new', 3));

    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      libraryKeys.lists(),
      libraryKeys.assets(),
      libraryKeys.groups(),
    ]);
    qc.clear();
  });

  it('delete invalidates library metadata', () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const options = deleteAudioMutationOptions(qc, 'track-a');

    options.onSuccess(undefined, { id: 'audio-old' });

    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      libraryKeys.lists(),
      libraryKeys.assets(),
      libraryKeys.groups(),
    ]);
    qc.clear();
  });

  it('a failed delete leaves library queries alone', async () => {
    server.use(
      http.delete(`${BASE}/v1/studio/audio/audio-fail`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const options = deleteAudioMutationOptions(qc, 'track-a');

    await expect(
      qc.getMutationCache().build(qc, options).execute({ id: 'audio-fail' }),
    ).rejects.toBeTruthy();

    expect(
      invalidate.mock.calls
        .map(([filters]) => filters?.queryKey)
        .filter((key) => Array.isArray(key) && key[0] === 'library'),
    ).toEqual([]);
    qc.clear();
  });

  it('reconcile refreshes timeline lists and audio details after a settled write', () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    reconcileTrackAudio(qc, 'project-a', 'track-a');
    expect(invalidate).toHaveBeenCalledTimes(5);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.audio('track-a'),
      studioKeys.track('track-a'),
      studioKeys.timelinesAll('track-a'),
      studioKeys.audioVersions('track-a'),
      studioKeys.tracks('project-a'),
    ]);
    qc.clear();
  });

  it('audio delete drops timeline lists and every cached detail for that audio', () => {
    const qc = new QueryClient();
    qc.setQueryData(studioKeys.timelines('track-a', 'audio-old'), { items: [] });
    qc.setQueryData(studioKeys.audioVersion('track-a', 'audio-old'), audio('audio-old', 1));
    qc.setQueryData(studioKeys.timeline('track-a', 'timeline-old'), {
      id: 'timeline-old',
      audio_version_id: 'audio-old',
    });
    qc.setQueryData(studioKeys.timeline('track-a', 'timeline-other'), {
      id: 'timeline-other',
      audio_version_id: 'audio-other',
    });
    const options = deleteAudioMutationOptions(qc, 'track-a');

    options.onSuccess(undefined, { id: 'audio-old' });

    expect(qc.getQueryData(studioKeys.timelines('track-a', 'audio-old'))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.audioVersion('track-a', 'audio-old'))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.timeline('track-a', 'timeline-old'))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.timeline('track-a', 'timeline-other'))).toEqual({
      id: 'timeline-other',
      audio_version_id: 'audio-other',
    });
    qc.clear();
  });

  it('sends only audio_version_id for set-current, including null when clearing', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.put(`${BASE}/v1/studio/tracks/track-a/current`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          id: 'track-a',
          library_project_id: 'project-a',
          position: 0,
          title: 'Track',
          current_plan_version_id: 'plan-1',
          current_lyrics_version_id: 'lyrics-1',
          current_audio_version_id: 'audio-1',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }),
    );
    const qc = new QueryClient();
    const options = setCurrentAudioMutationOptions(qc, 'project-a', 'track-a');
    await options.mutationFn('audio-1');
    await options.mutationFn(null);
    expect(bodies).toEqual([{ audio_version_id: 'audio-1' }, { audio_version_id: null }]);
    qc.clear();
  });

  it('audio and document writes share the track scope and serialize in submission order', async () => {
    const qc = new QueryClient();
    const started: string[] = [];
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const firstGate = new Promise<void>((resolve) => (releaseFirst = resolve));
    const requested = new Promise<void>((resolve) => (firstStarted = resolve));
    const version = createVersionMutationOptions(qc, 'track-a');
    const audioPatch = patchAudioMutationOptions(qc, 'track-a');
    expect(version.scope?.id).toBe(studioScopes.track('track-a'));
    expect(audioPatch.scope?.id).toBe(version.scope?.id);
    expect(audioPatch.mutationKey).toEqual(studioMutationKeys.trackAudio('track-a'));

    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/versions`, async ({ request }) => {
        started.push('version');
        firstStarted();
        await firstGate;
        const body = (await request.json()) as { content: unknown };
        return HttpResponse.json({
          version: makeTrackAudio({ id: 'ignored' }) as never,
          lyrics_detached: false,
          ...body,
        });
      }),
      http.patch(`${BASE}/v1/studio/audio/audio-1`, async () => {
        started.push('audio-patch');
        return HttpResponse.json(audio('audio-1', 1));
      }),
    );
    const first = qc
      .getMutationCache()
      .build(qc, version)
      .execute({
        kind: 'plan',
        content: { title: 'New', instrumental: false, references: [], sections: [] },
      } as never);
    await requested;
    const second = qc
      .getMutationCache()
      .build(qc, audioPatch)
      .execute({
        id: 'audio-1',
        patch: { label: 'Label' },
      });
    await Promise.resolve();
    expect(started).toEqual(['version']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(started).toEqual(['version', 'audio-patch']);
    qc.clear();
  });
});
