import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import { makeLibraryAssetItem } from '../factories/library';
import { makeStandardImageMedia } from '../factories/media';
import { registerMockLibraryAsset, resetMockLibraryAssets } from '../fixtures/libraryAssets';
import { resetLibraryMockStore } from './library';
import { resetStudioMockStore, setStudioMockLibraryName } from './studio';

const projectId = 'project-release-kit';

async function createTrack(): Promise<string> {
  await apiClient.PUT('/v1/studio/projects/{project_id}', {
    params: { path: { project_id: projectId } },
    body: { release_kind: 'album' },
  });
  const result = await apiClient.POST('/v1/studio/projects/{project_id}/tracks', {
    params: { path: { project_id: projectId } },
    body: { title: 'Release kit track' },
  });
  if (!result.data) throw new Error('Could not create the mock track.');
  return result.data.id;
}

function registerImage(
  assetRef: string,
  width: number | null,
  height: number | null,
  contentType = 'image/jpeg',
) {
  registerMockLibraryAsset(
    makeLibraryAssetItem({
      asset_ref: assetRef,
      source: 'upload',
      media: makeStandardImageMedia(assetRef.replace(':', '_'), {
        original: {
          url: `/v1/content/uploads/${assetRef.replace(':', '_')}`,
          width,
          height,
          content_type: contentType,
          size_bytes: 200_000,
        },
        asset_ref: assetRef,
      }),
      job_id: null,
    }),
  );
}

describe('Studio release kit mock API', () => {
  beforeEach(() => {
    resetStudioMockStore();
    resetLibraryMockStore();
    resetMockLibraryAssets();
    setStudioMockLibraryName(projectId, 'Release kit album');
  });
  afterEach(() => {
    resetStudioMockStore();
    resetLibraryMockStore();
  });

  it('normalizes text, enforces normalized limits and resolves album-art fallback on idempotent delete', async () => {
    const trackId = await createTrack();
    registerImage('upload:album', 1000, 1000);
    registerImage('upload:track', 1200, 1200);

    const album = await apiClient.PUT('/v1/studio/projects/{project_id}/artwork', {
      params: { path: { project_id: projectId } },
      body: { asset: 'upload:album' },
    });
    expect(album.data?.artwork?.asset.asset_ref).toBeNull();
    const fallback = await apiClient.GET('/v1/studio/tracks/{track_id}', {
      params: { path: { track_id: trackId } },
    });
    expect(fallback.data?.artwork?.source).toBe('project');

    const patch = await apiClient.PATCH('/v1/studio/tracks/{track_id}', {
      params: { path: { track_id: trackId } },
      body: { caption: '  First\nline  ', story: '  First\r\nSecond  ' },
    });
    expect(patch.data).toMatchObject({ caption: 'First line', story: 'First\nSecond' });
    const overLimit = await apiClient.PATCH('/v1/studio/tracks/{track_id}', {
      params: { path: { track_id: trackId } },
      body: { caption: 'x'.repeat(141) },
    });
    expect(overLimit.error).toMatchObject({
      error: 'document_invalid',
      detail: { issues: [{ path: 'caption', code: 'too_long_after_normalization' }] },
    });

    const setTrack = await apiClient.PUT('/v1/studio/tracks/{track_id}/artwork', {
      params: { path: { track_id: trackId } },
      body: { asset: 'upload:track' },
    });
    expect(setTrack.data?.artwork?.source).toBe('track');
    const remove = () =>
      apiClient.DELETE('/v1/studio/tracks/{track_id}/artwork', {
        params: { path: { track_id: trackId } },
      });
    expect((await remove()).data?.artwork?.source).toBe('project');
    expect((await remove()).data?.artwork?.source).toBe('project');
  });

  it('eligibility follows the backend order and reports artwork holders on delete', async () => {
    const trackId = await createTrack();
    registerImage('upload:small-webp', 700, 700, 'image/webp');
    registerImage('upload:wide-png', 1000, 999, 'image/png');
    registerImage('upload:small-png', 799, 799, 'image/png');
    registerImage('upload:unknown-png', null, null, 'image/png');
    const format = await apiClient.PUT('/v1/studio/tracks/{track_id}/artwork', {
      params: { path: { track_id: trackId } },
      body: { asset: 'upload:small-webp' },
    });
    expect(format.error).toMatchObject({
      error: 'artwork_not_eligible',
      detail: { reason: 'format_not_accepted' },
    });
    const nonsquare = await apiClient.PUT('/v1/studio/tracks/{track_id}/artwork', {
      params: { path: { track_id: trackId } },
      body: { asset: 'upload:wide-png' },
    });
    expect(nonsquare.error).toMatchObject({
      error: 'artwork_not_eligible',
      detail: { reason: 'not_square' },
    });
    const small = await apiClient.PUT('/v1/studio/tracks/{track_id}/artwork', {
      params: { path: { track_id: trackId } },
      body: { asset: 'upload:small-png' },
    });
    expect(small.error).toMatchObject({
      error: 'artwork_not_eligible',
      detail: { reason: 'too_small' },
    });
    const unknown = await apiClient.PUT('/v1/studio/tracks/{track_id}/artwork', {
      params: { path: { track_id: trackId } },
      body: { asset: 'upload:unknown-png' },
    });
    expect(unknown.error).toMatchObject({
      error: 'artwork_not_eligible',
      detail: { reason: 'dimensions_unknown' },
    });

    registerImage('upload:held-art', 1000, 1000);
    await apiClient.PUT('/v1/studio/projects/{project_id}/artwork', {
      params: { path: { project_id: projectId } },
      body: { asset: 'upload:held-art' },
    });
    const held = await apiClient.DELETE('/v1/library/assets/{asset_ref}', {
      params: { path: { asset_ref: 'upload:held-art' } },
    });
    expect(held.error).toMatchObject({
      error: 'asset_held',
      detail: { holders: [{ kind: 'studio.project_artwork', count: 1 }] },
    });
  });
});
