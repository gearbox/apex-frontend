import type { ImportRequest } from '$lib/queries/studioVersions';
import type { components } from '$lib/api/types';
import {
  optionsFromPlan,
  optionsFromSong,
  sameSunoOptions,
  toWirePlanOptions,
  type SunoOptions,
} from './sunoOptions';

export type SunoImportResult = components['schemas']['SunoImportOut'];

export type ImportOutcome =
  | { kind: 'nothing' }
  | { kind: 'plan'; plan: number }
  | { kind: 'plan_and_lyrics'; plan: number; lyrics: number }
  | { kind: 'plan_lyrics_cleared'; plan: number }
  | { kind: 'lyrics'; lyrics: number }
  | { kind: 'lyrics_cleared' };

function requiredVersionNumber(
  version: SunoImportResult['plan_version'] | SunoImportResult['lyrics_version'],
  kind: 'plan' | 'lyrics',
): number {
  if (!version)
    throw new Error(`Suno import response did not include the changed ${kind} version.`);
  return version.version_number;
}

/** Describe the document changes using only the import response. */
export function importOutcome(result: SunoImportResult): ImportOutcome {
  const planChanged = !result.plan_unchanged;
  const lyricsChanged = !result.lyrics_unchanged;
  if (!planChanged && !lyricsChanged) return { kind: 'nothing' };

  if (planChanged) {
    const plan = requiredVersionNumber(result.plan_version, 'plan');
    if (!lyricsChanged) return { kind: 'plan', plan };
    if (result.lyrics === null) return { kind: 'plan_lyrics_cleared', plan };
    return {
      kind: 'plan_and_lyrics',
      plan,
      lyrics: requiredVersionNumber(result.lyrics_version, 'lyrics'),
    };
  }

  if (result.lyrics === null) return { kind: 'lyrics_cleared' };
  return { kind: 'lyrics', lyrics: requiredVersionNumber(result.lyrics_version, 'lyrics') };
}

export type ImportOptionsChoice =
  | { mode: 'keep' }
  | { mode: 'set'; value: SunoOptions; maxMode: boolean; songTitle: string | null }
  | { mode: 'clear' };

export interface SunoImportForm {
  style: string;
  exclude: string;
  lyrics: string;
  title: string;
  instrumental: 'keep' | 'on' | 'off';
  language: string;
  options: ImportOptionsChoice;
}

type FillBaseline = Pick<SunoImportForm, 'title' | 'instrumental'> & {
  optionsMode: ImportOptionsChoice['mode'];
};

export const EMPTY_SUNO_IMPORT_FORM: SunoImportForm = {
  style: '',
  exclude: '',
  lyrics: '',
  title: '',
  instrumental: 'keep',
  language: '',
  options: { mode: 'keep' },
};

/** Build the immutable request snapshot used for both preview and import. */
export function buildImportRequest(form: SunoImportForm): ImportRequest {
  const request: ImportRequest = {
    style: form.style,
    exclude: form.exclude,
    lyrics: form.lyrics,
    title: form.title === '' ? null : form.title,
    instrumental: form.instrumental === 'keep' ? null : form.instrumental === 'on',
    language: form.language === '' ? null : form.language,
  };
  if (form.options.mode === 'clear') request.suno_options = null;
  else if (form.options.mode === 'set')
    request.suno_options = toWirePlanOptions(form.options.value);
  return request;
}

/** Compare every request field explicitly so a preview cannot be reused for edited data. */
export function sameImportRequest(left: ImportRequest, right: ImportRequest): boolean {
  return (
    left.title === right.title &&
    left.style === right.style &&
    left.exclude === right.exclude &&
    left.lyrics === right.lyrics &&
    left.instrumental === right.instrumental &&
    left.language === right.language &&
    sameOptionalSunoOptions(left.suno_options, right.suno_options)
  );
}

function sameOptionalSunoOptions(
  left: ImportRequest['suno_options'],
  right: ImportRequest['suno_options'],
): boolean {
  if (left === undefined || right === undefined) return left === right;
  if (left === null || right === null) return left === right;
  return sameSunoOptions(optionsFromPlan(left), optionsFromPlan(right));
}

interface FillContext {
  currentPlanVocalGender: SunoOptions['vocalGender'];
}

export interface FillResult {
  form: SunoImportForm;
  notes: Array<'title_too_long' | 'no_lyrics_instrumental' | 'max_mode'>;
}

export function fillBaseline(form: SunoImportForm): FillBaseline {
  return {
    title: form.title,
    instrumental: form.instrumental,
    optionsMode: form.options.mode,
  };
}

export function pruneFillNotes(
  notes: FillResult['notes'],
  form: SunoImportForm,
  baseline: FillBaseline,
): FillResult['notes'] {
  return notes.filter((note) => {
    if (note === 'title_too_long') return form.title === baseline.title;
    if (note === 'no_lyrics_instrumental') return form.instrumental === baseline.instrumental;
    return form.options.mode === baseline.optionsMode;
  });
}

/** Fill the text boxes and available options from a Suno song without changing the language. */
export function fillFromSong(
  form: SunoImportForm,
  song: components['schemas']['SunoSongDetailOut'],
  ctx: FillContext,
): FillResult {
  const notes: FillResult['notes'] = [];
  const titleTooLong = Array.from(song.title).length > 200;
  if (titleTooLong) notes.push('title_too_long');
  if (!song.has_lyrics) notes.push('no_lyrics_instrumental');
  if (song.max_mode) notes.push('max_mode');

  const instrumental = song.has_lyrics ? form.instrumental : 'on';
  let options = form.options;
  if (song.options !== null) {
    const value = optionsFromSong(
      song.options,
      instrumental === 'on' ? null : ctx.currentPlanVocalGender,
    );
    options = { mode: 'set', value, maxMode: song.max_mode, songTitle: song.title };
  }

  return {
    form: {
      ...form,
      style: song.style,
      exclude: song.exclude,
      lyrics: song.lyrics,
      title: titleTooLong ? '' : song.title,
      instrumental,
      options,
    },
    notes,
  };
}

function sameOptionsChoice(a: ImportOptionsChoice, b: ImportOptionsChoice): boolean {
  if (a.mode !== b.mode) return false;
  if (a.mode === 'keep' || a.mode === 'clear') return true;
  return (
    b.mode === 'set' &&
    sameSunoOptions(a.value, b.value) &&
    a.maxMode === b.maxMode &&
    a.songTitle === b.songTitle
  );
}

/** Say whether applying a song would replace data the user explicitly entered. */
export function fillWouldReplace(current: SunoImportForm, next: SunoImportForm): boolean {
  return (
    (current.style !== '' && current.style !== next.style) ||
    (current.exclude !== '' && current.exclude !== next.exclude) ||
    (current.lyrics !== '' && current.lyrics !== next.lyrics) ||
    (current.title !== '' && current.title !== next.title) ||
    (current.options.mode !== 'keep' && !sameOptionsChoice(current.options, next.options)) ||
    (current.instrumental !== 'keep' && current.instrumental !== next.instrumental)
  );
}

interface TextRange {
  start: number;
  end: number;
}

/** Return the selectable character offsets for a 1-based line, handling LF, CRLF and CR. */
export function lineRange(text: string, lineNumber: number): TextRange | null {
  if (!Number.isInteger(lineNumber) || lineNumber < 1) return null;
  let line = 1;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char !== '\r' && char !== '\n') continue;
    if (line === lineNumber) return { start, end: index };
    if (char === '\r' && text[index + 1] === '\n') index++;
    line++;
    start = index + 1;
  }
  return line === lineNumber ? { start, end: text.length } : null;
}

/** Place a structured import issue in exactly one field or in the general issue list. */
export function importIssueField(path: string): 'style' | 'exclude' | 'lyrics' | 'options' | null {
  const normalized = path.toLowerCase();
  if (normalized.startsWith('suno.')) return 'options';
  if (
    normalized.includes('global_style.avoid') ||
    normalized.includes('artist.global_avoid') ||
    normalized.includes('exclude')
  )
    return 'exclude';
  if (
    normalized.includes('global_style.tags') ||
    normalized.includes('tempo_bpm') ||
    normalized.includes('artist.style_tags')
  )
    return 'style';
  if (normalized.startsWith('lyrics') || normalized.includes('plan.sections')) return 'lyrics';
  return null;
}
