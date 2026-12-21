import { afterEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import { makeLibraryAssetItem } from '../factories/library';
import { makeCastMember } from '../factories/studio';
import { registerMockLibraryAsset, getMockLibraryAsset } from '../fixtures/libraryAssets';
import { addMockCastMember } from '../fixtures/studioCast';
import { server } from '../server';
import {
  castInvalidOrderHandler,
  castListNextPageErrorHandler,
  castMemberInUseHandler,
  castReferenceAttachErrorHandler,
  performerLinkErrorHandler,
  resetStudioCastMockStore,
} from './studio-cast';

afterEach(() => resetStudioCastMockStore());

describe('studio cast handlers', () => {
  it('normalizes names, rejects casefold duplicates, and holds/relinquishes reference assets', async () => {
    const asset = makeLibraryAssetItem({
      asset_ref: 'upload:cast_test',
      source: 'upload',
      job_id: null,
    });
    registerMockLibraryAsset(asset);
    const created = await apiClient.POST('/v1/studio/cast', {
      body: { name: '  Mira   Vale ', appearance: null, description: null },
    });
    expect(created.response.status).toBe(201);
    const memberId = created.data?.id;
    expect(created.data?.name).toBe('Mira Vale');
    if (!memberId) return;

    const duplicate = await apiClient.POST('/v1/studio/cast', {
      body: { name: 'mira vale', appearance: null, description: null },
    });
    expect(duplicate.error).toMatchObject({ error: 'cast_name_taken' });
    const added = await apiClient.POST('/v1/studio/cast/{member_id}/references', {
      params: { path: { member_id: memberId } },
      body: { label: 'Face', asset: asset.asset_ref },
    });
    expect(added.response.status).toBe(201);
    expect(getMockLibraryAsset(asset.asset_ref)?.held).toBe(true);
    const deleted = await apiClient.DELETE(
      '/v1/studio/cast/{member_id}/references/{reference_id}',
      {
        params: { path: { member_id: memberId, reference_id: added.data!.id } },
      },
    );
    expect(deleted.response.status).toBe(204);
    expect(getMockLibraryAsset(asset.asset_ref)?.held).toBe(false);
  });

  it('refuses to delete a member named by an artist', async () => {
    const member = makeCastMember({ id: '00000000-0000-4000-8000-000000000090' });
    addMockCastMember(member);
    const linked = await apiClient.POST('/v1/studio/artists', {
      body: {
        name: 'Artist linked to cast',
        persona: null,
        voice_notes: null,
        default_language: null,
        aesthetic_references: [],
        style_tags: [],
        global_avoid: [],
        performer_cast_member_id: member.id,
      },
    });
    expect(linked.response.status).toBe(201);
    const result = await apiClient.DELETE('/v1/studio/cast/{member_id}', {
      params: { path: { member_id: member.id } },
    });
    expect(result.error).toMatchObject({ error: 'cast_member_in_use' });
  });

  it('exports named handlers for cursor, attach, order, blocker, and link failures', async () => {
    const memberId = '00000000-0000-4000-8000-000000000092';
    server.use(
      castListNextPageErrorHandler,
      castReferenceAttachErrorHandler,
      castInvalidOrderHandler,
      castMemberInUseHandler,
      performerLinkErrorHandler,
    );
    const page = await apiClient.GET('/v1/studio/cast', {
      params: { query: { limit: 30, cursor: '1' } },
    });
    expect(page.error).toMatchObject({ error: 'service_unavailable' });
    const attach = await apiClient.POST('/v1/studio/cast/{member_id}/references', {
      params: { path: { member_id: memberId } },
      body: { label: 'Face', asset: 'upload:portrait' },
    });
    expect(attach.error).toMatchObject({ error: 'cast_limit_reached' });
    const order = await apiClient.PUT('/v1/studio/cast/{member_id}/references/order', {
      params: { path: { member_id: memberId } },
      body: { reference_ids: [] },
    });
    expect(order.error).toMatchObject({ error: 'invalid_order' });
    const deletion = await apiClient.DELETE('/v1/studio/cast/{member_id}', {
      params: { path: { member_id: memberId } },
    });
    expect(deletion.error).toMatchObject({ error: 'cast_member_in_use' });
    const link = await apiClient.PATCH('/v1/studio/artists/{artist_id}', {
      params: { path: { artist_id: 'artist-override' } },
      body: { performer_cast_member_id: memberId },
    });
    expect(link.error).toMatchObject({ error: 'cast_member_not_found' });
  });
});
