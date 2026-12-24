import { setStudioMockLibraryName, studioMockTrackCount, removeStudioMockProject } from './studio';
import { http, HttpResponse } from 'msw';
import { MOCK_BASE_URL as BASE } from '../config';
import {
  makeLibraryCursorPage,
  makeLibraryTagPage,
  makeLibraryAssetDetail,
  makeLibraryGroupDetail,
  makeLibraryOutputItem,
  makeLibraryGroupLineage,
} from '../factories/library';
import {
  getMockLibraryAsset,
  listMockUploadedAssets,
  mockArtworkHolders,
  registerMockLibraryAsset,
  resetMockLibraryAssets,
} from '../fixtures/libraryAssets';
import {
  makeVideoMediaObject,
  makeStandardImageMedia,
  makeMediaObject,
  makeAudioMediaObject,
} from '../factories/media';
import { codePointLength } from '$lib/studio/text';
import { makeDetailPeaks } from '../factories/studio';

const mockProjects = [
  {
    id: 'project_mock_001',
    name: 'Inspiration',
    description: null,
    asset_count: 2,
    created_at: '2025-06-01T12:00:00Z',
    updated_at: '2025-06-01T12:00:00Z',
  },
  {
    id: 'project_mock_002',
    name: 'Summer campaign',
    description: null,
    asset_count: 5,
    created_at: '2025-06-02T12:00:00Z',
    updated_at: '2025-06-02T12:00:00Z',
  },
  {
    id: 'project_mock_003',
    name: 'Product launch',
    description: null,
    asset_count: 1,
    created_at: '2025-06-03T12:00:00Z',
    updated_at: '2025-06-03T12:00:00Z',
  },
  {
    id: 'project_mock_004',
    name: 'Moodboard',
    description: null,
    asset_count: 8,
    created_at: '2025-06-04T12:00:00Z',
    updated_at: '2025-06-04T12:00:00Z',
  },
  {
    id: 'project_mock_005',
    name: 'Social posts',
    description: null,
    asset_count: 0,
    created_at: '2025-06-05T12:00:00Z',
    updated_at: '2025-06-05T12:00:00Z',
  },
  {
    id: 'project_mock_006',
    name: 'Client review',
    description: null,
    asset_count: 3,
    created_at: '2025-06-06T12:00:00Z',
    updated_at: '2025-06-06T12:00:00Z',
  },
  {
    id: 'project_mock_007',
    name: 'Reference set',
    description: null,
    asset_count: 12,
    created_at: '2025-06-07T12:00:00Z',
    updated_at: '2025-06-07T12:00:00Z',
  },
  {
    id: 'project_mock_008',
    name: 'Archive',
    description: null,
    asset_count: 2,
    created_at: '2025-06-08T12:00:00Z',
    updated_at: '2025-06-08T12:00:00Z',
  },
];

type MockLibraryProject = Omit<(typeof mockProjects)[number], 'description'> & {
  description: string | null;
};
let libraryProjects: MockLibraryProject[] = [];
let nextProjectId = 1;
const HELD_AUDIO_REF = 'upload:held_audio_mock_001';
export function resetLibraryMockStore(): void {
  resetMockLibraryAssets();
  libraryProjects = mockProjects.map((project) => ({ ...project }));
  nextProjectId = 1;
  for (const project of libraryProjects) setStudioMockLibraryName(project.id, project.name);
}
resetLibraryMockStore();

export const libraryHandlers = [
  // List
  http.get(`${BASE}/v1/library`, ({ request }) => {
    const url = new URL(request.url);
    const mediaType = url.searchParams.get('media_type');
    const source = url.searchParams.get('source');
    const cursor = url.searchParams.get('cursor');

    if (cursor) {
      return HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null });
    }

    if (mediaType === 'video') {
      return HttpResponse.json(
        makeLibraryCursorPage(2, {
          media: makeVideoMediaObject(),
          source: 'output',
          duration_ms: 4500,
        }),
      );
    }

    if (mediaType === 'audio') {
      return HttpResponse.json(
        makeLibraryCursorPage(
          1,
          {
            asset_ref: HELD_AUDIO_REF,
            source: 'upload',
            media: makeAudioMediaObject('held_audio_mock_001', 92_000),
            duration_ms: 92_000,
            held: true,
            expires_at: '2025-06-01T12:00:00Z',
            original_filename: 'held-audio.mp3',
            display_filename: 'held-audio.mp3',
            job_id: null,
            output_count: null,
            model: null,
            generation_type: null,
          },
          false,
        ),
      );
    }
    const uploaded = listMockUploadedAssets().filter(
      (item) => item.media.media_type === (mediaType ?? 'image'),
    );
    if (source === 'upload')
      return HttpResponse.json({
        items: uploaded,
        limit: 30,
        has_more: false,
        next_cursor: null,
      });

    const generated = makeLibraryCursorPage(6, {}, true).items;
    for (const item of generated) registerMockLibraryAsset(item);
    const items = source === 'output' ? generated : [...generated, ...uploaded];
    return HttpResponse.json({ items, limit: 30, has_more: true, next_cursor: 'mock-images-next' });
  }),

  // Tags
  http.get(`${BASE}/v1/library/tags`, () => HttpResponse.json(makeLibraryTagPage())),

  // Projects: shared with the Studio mock so that a project is one entity in both APIs.
  http.get(`${BASE}/v1/library/projects`, ({ request }) => {
    const url = new URL(request.url);
    const requested = Number(url.searchParams.get('limit'));
    const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 50) : 30;
    const rawCursor = url.searchParams.get('cursor');
    const offset = rawCursor && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
    const items = libraryProjects.slice(offset, offset + limit);
    const hasMore = offset + items.length < libraryProjects.length;
    return HttpResponse.json({
      items,
      limit,
      has_more: hasMore,
      next_cursor: hasMore ? String(offset + items.length) : null,
    });
  }),
  http.post(`${BASE}/v1/library/projects`, async ({ request }) => {
    const body = (await request.json()) as { name: string; description?: string | null };
    const name = body.name.trim();
    if (typeof body.description === 'string' && codePointLength(body.description) > 4000)
      return HttpResponse.json(
        { error: 'validation_error', message: 'Description is too long.', status_code: 422 },
        { status: 422 },
      );
    if (
      libraryProjects.some(
        (project) => project.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    )
      return HttpResponse.json(
        {
          error: 'project_name_conflict',
          message: 'Project name already exists.',
          status_code: 409,
        },
        { status: 409 },
      );
    const id = nextProjectId === 1 ? 'project_mock_new' : `project_mock_new_${nextProjectId}`;
    nextProjectId++;
    const now = new Date().toISOString();
    const project = {
      id,
      name,
      description: body.description ?? null,
      asset_count: 0,
      created_at: now,
      updated_at: now,
    };
    libraryProjects.push(project);
    setStudioMockLibraryName(id, name);
    return HttpResponse.json(project, { status: 201 });
  }),
  http.get(`${BASE}/v1/library/projects/:project_id`, ({ params }) => {
    const project = libraryProjects.find((item) => item.id === params.project_id);
    return project
      ? HttpResponse.json(project)
      : HttpResponse.json(
          { error: 'not_found', message: 'Project not found.', status_code: 404 },
          { status: 404 },
        );
  }),
  http.patch(`${BASE}/v1/library/projects/:project_id`, async ({ params, request }) => {
    const body = (await request.json()) as { name?: string; description?: string | null };
    const index = libraryProjects.findIndex((project) => project.id === params.project_id);
    if (index < 0)
      return HttpResponse.json(
        { error: 'not_found', message: 'Project not found.', status_code: 404 },
        { status: 404 },
      );
    if (typeof body.description === 'string' && codePointLength(body.description) > 4000)
      return HttpResponse.json(
        { error: 'validation_error', message: 'Description is too long.', status_code: 422 },
        { status: 422 },
      );
    const name = body.name?.trim() ?? libraryProjects[index].name;
    if (
      libraryProjects.some(
        (project) =>
          project.id !== params.project_id &&
          project.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    )
      return HttpResponse.json(
        {
          error: 'project_name_conflict',
          message: 'Project name already exists.',
          status_code: 409,
        },
        { status: 409 },
      );
    const updated = {
      ...libraryProjects[index],
      ...body,
      name,
      updated_at: new Date().toISOString(),
    };
    libraryProjects[index] = updated;
    setStudioMockLibraryName(updated.id, updated.name, updated.description);
    return HttpResponse.json(updated);
  }),
  http.delete(`${BASE}/v1/library/projects/:project_id`, ({ params }) => {
    const id = String(params.project_id);
    const count = studioMockTrackCount(id);
    if (count)
      return HttpResponse.json(
        {
          error: 'project_in_use',
          message: 'Project is in use.',
          status_code: 409,
          detail: { blockers: [{ code: 'studio_tracks', count }] },
        },
        { status: 409 },
      );
    const index = libraryProjects.findIndex((project) => project.id === id);
    if (index < 0)
      return HttpResponse.json(
        { error: 'not_found', message: 'Project not found.', status_code: 404 },
        { status: 404 },
      );
    libraryProjects.splice(index, 1);
    removeStudioMockProject(id);
    return new HttpResponse(null, { status: 204 });
  }),

  // Bulk selection actions
  http.post(`${BASE}/v1/library/assets/bulk`, async ({ request }) => {
    const body = (await request.json()) as { type: string; asset_refs: string[] };
    const results = body.asset_refs.map((asset_ref) =>
      body.type === 'delete' &&
      (asset_ref === HELD_AUDIO_REF || getMockLibraryAsset(asset_ref)?.held)
        ? { asset_ref, success: false, error: 'asset_held' }
        : { asset_ref, success: true },
    );
    const failed = results.filter((result) => !result.success).length;
    return HttpResponse.json(
      {
        op: body.type,
        results,
        succeeded: results.length - failed,
        failed,
      },
      { status: 201 },
    );
  }),

  // Deterministic overview and 60-second detail windows used by timeline waveforms.
  http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, ({ request }) => {
    const url = new URL(request.url);
    if (url.searchParams.get('level') === 'detail') {
      const totalBuckets = 9000;
      const fromMs = Number(url.searchParams.get('from_ms') ?? 0);
      const toMs = Number(url.searchParams.get('to_ms') ?? totalBuckets * 20);
      const fromBucket = Math.min(totalBuckets, Math.floor(fromMs / 20));
      const toBucket = Math.min(totalBuckets, Math.ceil(toMs / 20));
      return HttpResponse.json(
        makeDetailPeaks(fromBucket, totalBuckets, Math.max(0, toBucket - fromBucket)),
      );
    }
    return HttpResponse.json({
      version: 1,
      buckets: 1024,
      level: 'overview',
      peaks: Array.from({ length: 2048 }, (_, index) =>
        index % 2 === 0 ? -Math.round((index % 18) * 4) : Math.round((index % 26) * 3),
      ),
    });
  }),

  // Asset detail
  http.get(`${BASE}/v1/library/assets/:asset_ref`, ({ params }) => {
    const assetRef = params.asset_ref as string;
    const registered = getMockLibraryAsset(assetRef);
    if (registered) return HttpResponse.json(makeLibraryAssetDetail(registered));
    if (assetRef === HELD_AUDIO_REF)
      return HttpResponse.json(
        makeLibraryAssetDetail({
          asset_ref: assetRef,
          source: 'upload',
          media: makeAudioMediaObject('held_audio_mock_001', 92_000),
          duration_ms: 92_000,
          held: true,
          expires_at: '2025-06-01T12:00:00Z',
          original_filename: 'held-audio.mp3',
          display_filename: 'held-audio.mp3',
          job_id: null,
          output_count: null,
          model: null,
          generation_type: null,
        }),
      );
    return HttpResponse.json(
      makeLibraryAssetDetail({
        asset_ref: assetRef,
        media: makeStandardImageMedia('out_mock_001'),
      }),
    );
  }),

  // Group detail
  http.get(`${BASE}/v1/library/groups/:job_id`, ({ params }) => {
    const jobId = params.job_id as string;

    if (jobId === 'job_mock_i2i') {
      return HttpResponse.json(
        makeLibraryGroupDetail({
          job_id: jobId,
          badge: 'image',
          source_media: [
            {
              position: 0,
              asset_ref: 'upload:upload_mock_001',
              available: true,
              media: makeMediaObject({
                original: {
                  url: '/v1/content/uploads/upload_mock_001',
                  width: 1024,
                  height: 768,
                  content_type: 'image/jpeg',
                  size_bytes: 500000,
                },
              }),
            },
          ],
          generation_type: 'i2i',
          aspect_ratio: '16:9',
          lineage: makeLibraryGroupLineage({
            source_type: 'upload',
            source_upload_id: 'upload_mock_001',
            source_job_id: null,
            source_job_name: null,
            source_output_id: null,
          }),
          outputs: [
            makeLibraryOutputItem({
              id: 'out_i2i_001',
              asset_ref: 'output:out_i2i_001',
              media: makeStandardImageMedia('out_i2i_001'),
            }),
            makeLibraryOutputItem({
              id: 'out_i2i_002',
              asset_ref: 'output:out_i2i_002',
              output_index: 1,
              media: makeStandardImageMedia('out_i2i_002'),
            }),
          ],
        }),
      );
    }

    return HttpResponse.json(
      makeLibraryGroupDetail({
        job_id: jobId,
        outputs: [
          makeLibraryOutputItem({
            id: `out_${jobId}_001`,
            asset_ref: `output:out_${jobId}_001`,
            media: makeStandardImageMedia(`out_${jobId}_001`),
          }),
        ],
      }),
    );
  }),

  // Favorite toggle
  http.put(
    `${BASE}/v1/library/assets/:asset_ref/favorite`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.delete(
    `${BASE}/v1/library/assets/:asset_ref/favorite`,
    () => new HttpResponse(null, { status: 204 }),
  ),

  // Rename / project assignment
  http.patch(`${BASE}/v1/library/assets/:asset_ref`, async ({ params, request }) => {
    const body = (await request.json()) as {
      display_title?: string | null;
      project_id?: string | null;
    };
    return HttpResponse.json(
      makeLibraryAssetDetail({
        asset_ref: params.asset_ref as string,
        display_title: body.display_title ?? null,
        project_id: body.project_id,
      }),
    );
  }),

  // Delete
  http.delete(`${BASE}/v1/library/assets/:asset_ref`, ({ params }) => {
    const assetRef = String(params.asset_ref);
    const asset = getMockLibraryAsset(assetRef);
    if (assetRef === HELD_AUDIO_REF || asset?.held) {
      const holders = mockArtworkHolders(assetRef);
      return HttpResponse.json(
        {
          error: 'asset_held',
          message: 'This asset is in use by Studio.',
          status_code: 409,
          detail: {
            holders: holders.length ? holders : [{ kind: 'studio.track_audio', count: 1 }],
          },
        },
        { status: 409 },
      );
    }
    return new HttpResponse(null, { status: 204 });
  }),
];

/** Named override for audio uploaded before detail peaks were backfilled. */
export const detailPeaksNotReadyHandler = http.get(
  `${BASE}/v1/library/assets/:asset_ref/peaks`,
  ({ request }) => {
    if (new URL(request.url).searchParams.get('level') !== 'detail') {
      return HttpResponse.json({
        version: 1,
        buckets: 1024,
        level: 'overview',
        peaks: Array.from({ length: 2048 }, (_, index) => (index % 2 === 0 ? -24 : 36)),
      });
    }
    return HttpResponse.json(
      { error: 'peaks_not_ready', message: 'Detailed peaks are not ready.', status_code: 409 },
      { status: 409 },
    );
  },
);
