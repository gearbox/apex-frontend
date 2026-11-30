import { describe, expect, it } from 'vitest';
import { MOCK_BASE_URL as BASE } from '../config';
import '../server';

async function upload(name: string, type: string): Promise<Response> {
  const boundary = 'mock-audio-upload-boundary';
  const body = [
    `--${boundary}`,
    `Content-Disposition: form-data; name="data"; filename="${name}"`,
    `Content-Type: ${type}`,
    '',
    'audio bytes',
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return fetch(`${BASE}/v1/storage/upload`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  });
}

describe('storage upload mock', () => {
  it('returns an audio upload object with duration and no variants', async () => {
    const response = await upload('take.mp3', 'audio/mpeg');
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result.filename).toBe('take.mp3');
    expect(result.media).toMatchObject({
      media_type: 'audio',
      original: { content_type: 'audio/mpeg', duration_ms: 30_000 },
      variants: [],
    });
  });

  it('supports duration and invalid-audio fixture errors', async () => {
    const tooShort = await upload('too-short.mp3', 'audio/mpeg');
    expect(tooShort.status).toBe(422);
    expect(await tooShort.json()).toMatchObject({ error: 'audio_duration_out_of_range' });

    const invalid = await upload('bad.wav', 'audio/wav');
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toMatchObject({ error: 'invalid_audio' });
  });
});
