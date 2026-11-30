import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import { audioFileProblem, audioUploadError } from './audioUpload';

function file(name: string, type: string, size = 10): File {
  return { name, type, size } as File;
}

describe('audio upload helpers', () => {
  it('accepts a known extension or a known MIME type for server validation', () => {
    expect(audioFileProblem(file('demo.mp3', 'application/octet-stream'))).toBeNull();
    expect(audioFileProblem(file('demo.unknown', 'audio/flac'))).toBeNull();
  });

  it('rejects oversized and unknown files before upload', () => {
    expect(audioFileProblem(file('large.mp3', 'audio/mpeg', 80 * 1024 * 1024 + 1))).toBe(
      'too_large',
    );
    expect(audioFileProblem(file('notes.txt', 'text/plain'))).toBe('not_audio');
  });

  it('maps every backend audio validation code', () => {
    const errors = [
      ['audio_format_not_supported', 'audio_upload_format'],
      ['audio_has_video', 'audio_upload_has_video'],
      ['invalid_audio', 'audio_upload_invalid'],
      ['audio_codec_not_supported', 'audio_upload_codec'],
    ] as const;
    for (const [code] of errors) {
      expect(
        audioUploadError(
          new ApiRequestError({
            error: code,
            message: 'server detail',
            status_code: 422,
          }),
        ),
      ).not.toBe('');
    }
  });

  it('keeps the server file size message and duration bounds', () => {
    expect(
      audioUploadError(
        new ApiRequestError({
          error: 'file_too_large',
          message: 'Maximum size: 80MB',
          status_code: 400,
        }),
      ),
    ).toBe('Maximum size: 80MB');
    expect(
      audioUploadError(
        new ApiRequestError({
          error: 'audio_duration_out_of_range',
          message: 'bad duration',
          status_code: 422,
          detail: { min_seconds: 8, max_seconds: 60 },
        }),
      ),
    ).toContain('8');
  });

  it('hides globally handled legal errors and maps network failures generically', () => {
    expect(
      audioUploadError(
        new ApiRequestError({ error: 'legal_required', message: '', status_code: 428 }),
      ),
    ).toBe('');
    expect(audioUploadError(new TypeError('network'))).not.toBe('');
  });
});
