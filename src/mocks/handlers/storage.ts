import { http, HttpResponse } from 'msw';
import { MOCK_BASE_URL as BASE } from '../config';
import { makeAudioMediaObject, makeMediaObject, makeStandardImageMedia } from '../factories/media';
import { registerMockLibraryAsset } from '../fixtures/libraryAssets';

let nextAudioUploadId = 1;
let nextImageUploadId = 1;

function makeVideoUploadMediaObject(uploadId: string) {
  return makeMediaObject({
    media_type: 'video',
    original: {
      url: `/v1/content/uploads/${uploadId}`,
      width: null,
      height: null,
      content_type: 'video/mp4',
      size_bytes: 5_000_000,
    },
    // Video poster generation is best-effort, so callers must support no variants.
    variants: [],
  });
}

export const storageHandlers = [
  // Storage stats
  http.get(`${BASE}/v1/storage/stats`, () =>
    HttpResponse.json({ upload_count: 6, output_count: 14, total_bytes: 3145728, total_mb: 3 }),
  ),

  // Read multipart text rather than calling request.formData(): MSW's Node
  // interceptor can hang on jsdom File bodies, while text parsing is covered by
  // upload.test.ts's frame-lineage request coverage.
  http.post(`${BASE}/v1/storage/upload`, async ({ request }) => {
    const body = await request.text();
    const filePart =
      /Content-Disposition: form-data; name="data"; filename="([^"]*)"\r\nContent-Type: ([^\r\n]+)/iu.exec(
        body,
      );
    const filename = filePart?.[1] ?? 'uploaded.mp4';
    const contentType = filePart?.[2] ?? '';
    if (contentType.startsWith('image/')) {
      // Artwork crop files encode their output dimensions in their filename so the mock can
      // exercise the same eligibility checks as the backend. Other image uploads default to 1024².
      const dimensions = /^artwork-(\d+)x(\d+)\.(?:jpg|jpeg|png)$/iu.exec(filename);
      const width = Number(dimensions?.[1] ?? 1024);
      const height = Number(dimensions?.[2] ?? 1024);
      const uploadId = `upload_new_image_${nextImageUploadId++}`;
      const assetRef = `upload:${uploadId}`;
      const media = makeStandardImageMedia(uploadId, {
        original: {
          url: `/v1/content/uploads/${uploadId}`,
          width,
          height,
          content_type: contentType,
          size_bytes: 102_400,
        },
        variants: [
          {
            label: 'sm',
            width: 150,
            height: Math.round((150 * height) / width),
            url: `/v1/content/uploads/${uploadId}_sm`,
          },
          {
            label: 'md',
            width: 512,
            height: Math.round((512 * height) / width),
            url: `/v1/content/uploads/${uploadId}_md`,
          },
        ],
        asset_ref: assetRef,
      });
      registerMockLibraryAsset({
        asset_ref: assetRef,
        source: 'upload',
        media,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        held: false,
        display_title: null,
        original_filename: filename,
        display_filename: filename,
        is_favorite: false,
        duration_ms: null,
        job_id: null,
        output_count: null,
        model: null,
        generation_type: null,
        available_actions: ['favorite', 'rename', 'download', 'delete'],
        tags: [],
      });
      return HttpResponse.json(
        {
          id: uploadId,
          filename,
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          media,
        },
        { status: 201 },
      );
    }
    if (contentType.startsWith('audio/')) {
      if (filename === 'too-short.mp3') {
        return HttpResponse.json(
          {
            error: 'audio_duration_out_of_range',
            message: 'Audio duration is outside the supported range.',
            status_code: 422,
            detail: { min_seconds: 5, max_seconds: 900 },
          },
          { status: 422 },
        );
      }
      if (filename === 'bad.wav') {
        return HttpResponse.json(
          { error: 'invalid_audio', message: 'Audio file could not be decoded.', status_code: 422 },
          { status: 422 },
        );
      }
      const uploadId = `upload_new_audio_${nextAudioUploadId++}`;
      return HttpResponse.json(
        {
          id: uploadId,
          filename,
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
          media: makeAudioMediaObject(uploadId, 30_000),
        },
        { status: 201 },
      );
    }

    // Video fixture intentionally has no poster variants.
    const uploadId = 'upload_new_video_001';
    return HttpResponse.json(
      {
        id: uploadId,
        filename,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
        media: makeVideoUploadMediaObject(uploadId),
      },
      { status: 201 },
    );
  }),

  // Content proxy stubs for upload thumbnails
  http.get(
    `${BASE}/v1/content/uploads/:image_id`,
    () =>
      new HttpResponse(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'private, no-store',
        },
      }),
  ),

  // Content proxy stubs for output images
  http.get(
    `${BASE}/v1/content/outputs/:output_id`,
    () =>
      new HttpResponse(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'private, no-store',
        },
      }),
  ),
];
