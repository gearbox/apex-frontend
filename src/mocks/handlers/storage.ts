import { http, HttpResponse } from 'msw';
import { MOCK_BASE_URL as BASE } from '../config';
import { makeAudioMediaObject, makeMediaObject } from '../factories/media';

let nextAudioUploadId = 1;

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

  http.get(`${BASE}/v1/content/suno-songs/:song_id`, ({ request }) => {
    const bytes = new Uint8Array(16_384);
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = index % 255;
    const range = request.headers.get('Range');
    const match = range ? /^bytes=(\d+)-(\d*)$/u.exec(range) : null;
    if (match) {
      const start = Math.min(Number(match[1]), bytes.length - 1);
      const end = Math.min(match[2] ? Number(match[2]) : bytes.length - 1, bytes.length - 1);
      if (end < start) return new HttpResponse(null, { status: 416 });
      return new HttpResponse(bytes.slice(start, end + 1), {
        status: 206,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'private, no-store',
        },
      });
    }
    return new HttpResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(bytes.length),
        'Cache-Control': 'private, no-store',
      },
    });
  }),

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
