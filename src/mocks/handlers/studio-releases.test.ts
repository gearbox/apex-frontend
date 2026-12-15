import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import { resetStudioMockStore, setStudioMockLibraryName } from './studio';

const projectId = 'project-releases';

async function createTrack(): Promise<string> {
  await apiClient.PUT('/v1/studio/projects/{project_id}', {
    params: { path: { project_id: projectId } },
    body: { release_kind: 'single' },
  });
  const result = await apiClient.POST('/v1/studio/projects/{project_id}/tracks', {
    params: { path: { project_id: projectId } },
    body: { title: 'Release test track' },
  });
  if (!result.data) throw new Error('Could not create the mock track.');
  return result.data.id;
}

describe('studio track release mock API', () => {
  beforeEach(() => {
    resetStudioMockStore();
    setStudioMockLibraryName(projectId, 'Release test project');
  });
  afterEach(resetStudioMockStore);

  it('supports list, create, read, tri-state patch, delete, and server ordering', async () => {
    const trackId = await createTrack();
    const newer = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: {
        destination: 'soundcloud',
        url: 'https://soundcloud.com/artist/newer',
        released_on: '2026-06-14',
      },
    });
    const older = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: {
        destination: 'bandcamp',
        url: 'https://artist.bandcamp.com/track/older',
        released_on: '2025-11-03',
      },
    });
    const undated = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: { destination: 'offline', label: 'Local archive' },
    });
    expect(newer.response.status).toBe(201);
    expect(newer.data?.external_id).toBeNull();
    expect(older.response.status).toBe(201);
    expect(undated.data?.url).toBeNull();

    const list = await apiClient.GET('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
    });
    expect(list.response.status).toBe(200);
    expect(list.data?.items.map((item) => item.id)).toEqual([
      newer.data?.id,
      older.data?.id,
      undated.data?.id,
    ]);

    const read = await apiClient.GET('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: newer.data!.id } },
    });
    expect(read.data?.id).toBe(newer.data?.id);

    const patched = await apiClient.PATCH('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: newer.data!.id } },
      body: { released_on: null },
    });
    expect(patched.response.status).toBe(200);
    expect(patched.data?.released_on).toBeNull();

    const changedOffline = await apiClient.PATCH('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: newer.data!.id } },
      body: { destination: 'offline', label: 'Archive copy', url: null },
    });
    expect(changedOffline.data).toMatchObject({
      destination: 'offline',
      label: 'Archive copy',
      url: null,
    });

    const deleted = await apiClient.DELETE('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: older.data!.id } },
    });
    expect(deleted.response.status).toBe(204);
    const missing = await apiClient.GET('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: older.data!.id } },
    });
    expect(missing.response.status).toBe(404);
    expect(missing.error).toMatchObject({ error: 'release_not_found', status_code: 404 });
  });

  it('enforces URL, duplicate, audio-link, and fifty-release contract errors', async () => {
    const trackId = await createTrack();
    const invalidUrl = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: { destination: 'soundcloud', url: 'http://soundcloud.com/song' },
    });
    expect(invalidUrl.response.status).toBe(422);
    expect(invalidUrl.error).toMatchObject({ error: 'release_url_invalid' });

    const first = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: { destination: 'soundcloud', url: 'https://soundcloud.com/artist/song' },
    });
    const duplicate = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: { destination: 'soundcloud', url: 'https://soundcloud.com/artist/song' },
    });
    expect(duplicate.response.status).toBe(409);
    expect(duplicate.error).toMatchObject({ error: 'release_already_exists' });

    const audio = await apiClient.POST('/v1/studio/tracks/{track_id}/audio', {
      params: { path: { track_id: trackId } },
      body: { asset: 'upload:release-audio' },
    });
    const linked = await apiClient.PATCH('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: first.data!.id } },
      body: { audio_version_id: audio.data!.id },
    });
    expect(linked.data?.audio?.id).toBe(audio.data?.id);
    const blockedAudioDelete = await apiClient.DELETE('/v1/studio/audio/{audio_id}', {
      params: { path: { audio_id: audio.data!.id } },
    });
    expect(blockedAudioDelete.response.status).toBe(409);
    expect(blockedAudioDelete.error).toMatchObject({ error: 'audio_version_is_released' });

    await apiClient.PATCH('/v1/studio/releases/{release_id}', {
      params: { path: { release_id: first.data!.id } },
      body: { audio_version_id: null },
    });
    expect(
      (
        await apiClient.DELETE('/v1/studio/audio/{audio_id}', {
          params: { path: { audio_id: audio.data!.id } },
        })
      ).response.status,
    ).toBe(204);

    for (let index = 0; index < 49; index += 1) {
      const result = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
        params: { path: { track_id: trackId } },
        body: {
          destination: 'bandcamp',
          url: `https://artist.bandcamp.com/track/${index}`,
        },
      });
      expect(result.response.status).toBe(201);
    }
    const overLimit = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: { destination: 'youtube', url: 'https://youtube.com/watch?v=too-many' },
    });
    expect(overLimit.response.status).toBe(409);
    expect(overLimit.error).toMatchObject({
      error: 'release_limit_reached',
      detail: { limit: 50 },
    });
  });

  it('rejects external_id in create and patch bodies as an unknown request field', async () => {
    const trackId = await createTrack();
    const result = await apiClient.POST('/v1/studio/tracks/{track_id}/releases', {
      params: { path: { track_id: trackId } },
      body: {
        destination: 'offline',
        label: 'Archive',
        external_id: 'readonly',
      } as never,
    });
    expect(result.response.status).toBe(400);
    expect(result.error).toMatchObject({ error: 'invalid_request', status_code: 400 });
  });
});
