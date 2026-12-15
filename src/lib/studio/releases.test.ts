import { describe, expect, it } from 'vitest';
import type { TrackRelease } from '$lib/queries/studioReleases';
import {
  compareReleases,
  destinationLabel,
  normalizedRelease,
  releaseHost,
  releasePatchFromDiff,
  validateReleaseForm,
  type ReleaseForm,
} from './releases';
import * as m from '$paraglide/messages';

function release(overrides: Partial<TrackRelease> = {}): TrackRelease {
  return {
    id: 'release-a',
    track_id: 'track-a',
    destination: 'soundcloud',
    label: null,
    url: 'https://soundcloud.com/artist/song',
    released_on: null,
    audio: null,
    external_id: null,
    note: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

const form = (overrides: Partial<ReleaseForm> = {}): ReleaseForm => ({
  destination: 'soundcloud',
  label: '',
  url: 'https://soundcloud.com/artist/song',
  released_on: '2026-06-01',
  audio_version_id: 'audio-a',
  note: '',
  ...overrides,
});

describe('track release helpers', () => {
  it('uses shared translated destination labels', () => {
    expect(destinationLabel('other')).toBe(m.studio_track_release_destination_other());
    expect(destinationLabel('offline')).toBe(m.studio_track_release_destination_offline());
    expect(destinationLabel('soundcloud')).toBe('SoundCloud');
  });

  it('normalizes create fields for contract writes', () => {
    expect(
      normalizedRelease(
        form({ destination: 'offline', label: '  Archive  ', url: 'ignored', note: '  note  ' }),
      ),
    ).toEqual({
      destination: 'offline',
      label: 'Archive',
      url: null,
      released_on: '2026-06-01',
      audio_version_id: 'audio-a',
      note: 'note',
    });
  });

  it('releaseHost never throws for empty or malformed URLs', () => {
    expect(releaseHost('https://soundcloud.com:8443/song')).toBe('soundcloud.com:8443');
    expect(releaseHost('not a url')).toBe('');
    expect(releaseHost(null)).toBe('');
  });

  it('compareReleases matches dated, undated, and timestamp/id tie order', () => {
    const newerDate = release({ id: 'dated-new', released_on: '2026-02-01' });
    const olderDate = release({ id: 'dated-old', released_on: '2026-01-01' });
    const late = release({ id: 'undated-late', created_at: '2026-03-02T00:00:00Z' });
    const early = release({ id: 'undated-early', created_at: '2026-03-01T00:00:00Z' });
    const tieA = release({ id: 'release-a', created_at: '2026-04-01T00:00:00Z' });
    const tieZ = release({ id: 'release-z', created_at: '2026-04-01T00:00:00Z' });

    expect([olderDate, early, tieA, late, tieZ, newerDate].sort(compareReleases)).toEqual([
      newerDate,
      olderDate,
      tieZ,
      tieA,
      late,
      early,
    ]);
  });

  it('releasePatchFromDiff omits unchanged fields and sends null to clear the date', () => {
    expect(releasePatchFromDiff(form(), form({ released_on: '' }))).toEqual({ released_on: null });
    expect(releasePatchFromDiff(form(), form())).toEqual({});
  });

  it('releasePatchFromDiff clears the URL in the same patch when switching Offline', () => {
    expect(
      releasePatchFromDiff(form(), form({ destination: 'offline', label: 'Archive', url: '' })),
    ).toEqual({ destination: 'offline', label: 'Archive', url: null });
  });

  it('rejects http, userinfo, fragment, and raw whitespace in release URLs', () => {
    for (const url of [
      'http://soundcloud.com/song',
      'https://user:pass@soundcloud.com/song',
      'https://soundcloud.com/song#section',
      'https://soundcloud.com/a song',
      'https://soundcloud.com/artist\u00a0song',
    ]) {
      expect(validateReleaseForm(form({ url }), '2026-06-14')).toMatchObject({
        url: 'url_invalid',
      });
    }
    expect(validateReleaseForm(form(), '2026-06-14')).toEqual({});
  });

  it('requires Other and Offline labels and validates release date bounds', () => {
    expect(
      validateReleaseForm(
        form({ destination: 'other', label: '', url: 'https://label.example/track' }),
        '2026-06-14',
      ),
    ).toMatchObject({ label: 'label_required' });
    expect(
      validateReleaseForm(
        form({ destination: 'offline', label: 'Local archive', url: '' }),
        '2026-06-14',
      ),
    ).toEqual({});
    expect(validateReleaseForm(form({ released_on: '1949-12-31' }), '2026-06-14')).toMatchObject({
      released_on: 'date_out_of_range',
    });
    expect(validateReleaseForm(form({ released_on: '2027-06-16' }), '2026-06-14')).toMatchObject({
      released_on: 'date_out_of_range',
    });
  });
});
