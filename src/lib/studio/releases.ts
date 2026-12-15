import type { components } from '$lib/api/types';
import { STUDIO_LIMITS } from './limits';
import { codePointLength } from './text';
import * as m from '$paraglide/messages';

export type TrackRelease = components['schemas']['TrackReleaseOut'];
export type ReleaseDestination = components['schemas']['StudioReleaseDestination'];
export type TrackReleaseCreate = components['schemas']['TrackReleaseCreate'];

export const DESTINATIONS: readonly {
  value: ReleaseDestination;
  name: string;
  needsUrl: boolean;
  needsLabel: boolean;
}[] = [
  { value: 'soundcloud', name: 'SoundCloud', needsUrl: true, needsLabel: false },
  { value: 'bandcamp', name: 'Bandcamp', needsUrl: true, needsLabel: false },
  { value: 'youtube', name: 'YouTube', needsUrl: true, needsLabel: false },
  { value: 'tiktok', name: 'TikTok', needsUrl: true, needsLabel: false },
  { value: 'suno', name: 'Suno', needsUrl: true, needsLabel: false },
  { value: 'spotify', name: 'Spotify', needsUrl: true, needsLabel: false },
  { value: 'apple_music', name: 'Apple Music', needsUrl: true, needsLabel: false },
  { value: 'other', name: 'Other', needsUrl: true, needsLabel: true },
  { value: 'offline', name: 'Offline', needsUrl: false, needsLabel: true },
];

export function destinationLabel(destination: ReleaseDestination): string {
  if (destination === 'other') return m.studio_track_release_destination_other();
  if (destination === 'offline') return m.studio_track_release_destination_offline();
  return DESTINATIONS.find((item) => item.value === destination)?.name ?? destination;
}

export type ReleaseForm = {
  destination: ReleaseDestination;
  label: string;
  url: string;
  released_on: string;
  audio_version_id: string;
  note: string;
};

export type ReleaseField = keyof ReleaseForm | 'form';
export type ReleaseIssueCode =
  | 'required'
  | 'label_required'
  | 'label_too_long'
  | 'url_invalid'
  | 'date_invalid'
  | 'date_out_of_range'
  | 'note_too_long';
export type FieldIssues = Partial<Record<ReleaseField, ReleaseIssueCode>>;

function compareDescending(a: string, b: string): number {
  return a === b ? 0 : a < b ? 1 : -1;
}

/** Keep the REST list order when an entity is inserted or updated in the cache. */
export function compareReleases(a: TrackRelease, b: TrackRelease): number {
  if (a.released_on !== b.released_on) {
    if (a.released_on === null) return 1;
    if (b.released_on === null) return -1;
    return compareDescending(a.released_on, b.released_on);
  }
  return compareDescending(a.created_at, b.created_at) || compareDescending(a.id, b.id);
}

/** Return the display host for a stored URL, without allowing malformed data to throw. */
export function releaseHost(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function validCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day
  );
}

function datePlusDays(value: string, days: number): string {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function hasBlockedUrlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return (
      /\s/u.test(character) ||
      codePoint <= 0x1f ||
      codePoint === 0x7f ||
      codePoint === 0x85 ||
      codePoint === 0x200e ||
      codePoint === 0x200f ||
      (codePoint >= 0x202a && codePoint <= 0x202e) ||
      (codePoint >= 0x2066 && codePoint <= 0x2069)
    );
  });
}

function validReleaseUrl(value: string): boolean {
  if (
    !value ||
    codePointLength(value) > STUDIO_LIMITS.releaseUrl ||
    hasBlockedUrlCharacter(value) ||
    value.includes('#')
  ) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password &&
      !value
        .slice(value.indexOf('://') + 3)
        .split(/[/?#]/, 1)[0]
        ?.includes('@')
    );
  } catch {
    return false;
  }
}

/** Client-side mirror of the release contract. The API remains authoritative. */
export function validateReleaseForm(form: ReleaseForm, today: string): FieldIssues {
  const issues: FieldIssues = {};
  const destination = DESTINATIONS.find((item) => item.value === form.destination);
  if (!destination) issues.destination = 'required';

  const label = form.label.trim();
  if (destination?.needsLabel && !label) issues.label = 'label_required';
  else if (label && codePointLength(label) > STUDIO_LIMITS.releaseLabel)
    issues.label = 'label_too_long';

  if (destination?.needsUrl && !validReleaseUrl(form.url)) issues.url = 'url_invalid';
  if (!destination?.needsUrl && form.url) issues.url = 'url_invalid';

  if (form.released_on) {
    if (!validCalendarDate(form.released_on) || !validCalendarDate(today)) {
      issues.released_on = 'date_invalid';
    } else if (form.released_on < '1950-01-01' || form.released_on > datePlusDays(today, 366)) {
      issues.released_on = 'date_out_of_range';
    }
  }

  if (codePointLength(form.note.trim()) > STUDIO_LIMITS.releaseNote) issues.note = 'note_too_long';
  return issues;
}

/** Normalize the form once for both create requests and edit diffs. */
export function normalizedRelease(form: ReleaseForm): TrackReleaseCreate {
  return {
    destination: form.destination,
    label: form.label.trim() || null,
    url: form.destination === 'offline' ? null : form.url,
    released_on: form.released_on || null,
    audio_version_id: form.audio_version_id || null,
    note: form.note.trim() || null,
  };
}

/** Build a tri-state PATCH, preserving omitted fields and explicit null clears. */
export function releasePatchFromDiff(
  snapshot: ReleaseForm,
  form: ReleaseForm,
): components['schemas']['TrackReleasePatch'] {
  const before = normalizedRelease(snapshot);
  const after = normalizedRelease(form);
  const patch: components['schemas']['TrackReleasePatch'] = {};
  const fields: (keyof TrackReleaseCreate)[] = [
    'destination',
    'label',
    'url',
    'released_on',
    'audio_version_id',
    'note',
  ];
  for (const field of fields) {
    if (before[field] === after[field]) continue;
    switch (field) {
      case 'destination':
        patch.destination = after.destination;
        break;
      case 'label':
        patch.label = after.label;
        break;
      case 'url':
        patch.url = after.url;
        break;
      case 'released_on':
        patch.released_on = after.released_on;
        break;
      case 'audio_version_id':
        patch.audio_version_id = after.audio_version_id;
        break;
      case 'note':
        patch.note = after.note;
        break;
    }
  }
  return patch;
}

/** Format an API calendar date in the user's locale without a local timezone shift. */
export function formatReleaseDate(value: string, locale: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}
