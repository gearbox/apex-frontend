import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import { buildSong, newDraft } from './songDraft';
import { mapServerIssues } from './editorIssues';

describe('mapServerIssues', () => {
  it('maps server Suno paths to the options fieldset', () => {
    const error = new ApiRequestError({
      error: 'document_invalid',
      message: 'Invalid document',
      status_code: 422,
      detail: {
        issues: [
          { path: 'suno.vocal_gender', code: 'vocals_on_instrumental' },
          { path: 'suno.model', code: 'invalid_suno_model' },
        ],
      },
    });

    expect(
      mapServerIssues(error, buildSong(newDraft('blank', 'Song', 'en', () => 's1'))).map(
        ({ target, path }) => ({ target, path }),
      ),
    ).toEqual([
      { target: { kind: 'song', field: 'suno' }, path: 'suno.vocal_gender' },
      { target: { kind: 'song', field: 'suno' }, path: 'suno.model' },
    ]);
  });
});
