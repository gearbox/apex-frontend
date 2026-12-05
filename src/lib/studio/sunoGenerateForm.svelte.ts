import type { components } from '$lib/api/types';

export interface GenerateOpenSnapshot {
  pair: { planVersionId: string; lyricsVersionId: string | null } | null;
  planVersionNumber: number | null;
  lyricsVersionNumber: number | null;
  instrumental: boolean;
  /** undefined = artist is still loading; null = the artist has no Suno voice. */
  artistVoiceId: string | null | undefined;
}

export type SunoVoiceChoice =
  { kind: 'artist' } | { kind: 'none' } | { kind: 'voice'; id: string; name: string };

export interface SunoGenerateValues {
  model: string | null;
  voice: SunoVoiceChoice;
  vocalGender: 'male' | 'female' | null;
}

export interface SunoGenerateSnapshot {
  pair: { planVersionId: string; lyricsVersionId: string | null };
  values: SunoGenerateValues;
  instrumental: boolean;
  artistVoiceId: string | null;
  voicesAllowed: boolean;
}

export function effectiveVoice(
  choice: SunoVoiceChoice,
  ctx: { artistVoiceId: string | null; voicesAllowed: boolean },
): SunoVoiceChoice {
  if (!ctx.voicesAllowed) return { kind: 'none' };
  if (choice.kind === 'artist' && ctx.artistVoiceId === null) return { kind: 'none' };
  if (choice.kind === 'voice' && choice.id === ctx.artistVoiceId) return { kind: 'artist' };
  return choice;
}

type SunoGenerationCreate = components['schemas']['SunoGenerationCreate'];

export function buildGenerationBody(snapshot: SunoGenerateSnapshot): SunoGenerationCreate {
  const body: SunoGenerationCreate = {
    plan_version_id: snapshot.pair.planVersionId,
    lyrics_version_id: snapshot.pair.lyricsVersionId,
    ...(snapshot.values.model !== null ? { model: snapshot.values.model } : {}),
  };
  if (snapshot.instrumental) return body;

  const voice = effectiveVoice(snapshot.values.voice, {
    artistVoiceId: snapshot.artistVoiceId,
    voicesAllowed: snapshot.voicesAllowed,
  });
  if (voice.kind === 'artist') return body;
  if (voice.kind === 'voice') {
    body.voice_id = voice.id;
    return body;
  }
  if (snapshot.artistVoiceId !== null) body.voice_id = null;
  if (snapshot.values.vocalGender !== null) {
    body.vocal_gender = snapshot.values.vocalGender;
  }
  return body;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

interface RetryAttempt {
  key: string;
  body: string;
}

export class SunoGenerateForm {
  values = $state<SunoGenerateValues>({
    model: null,
    voice: { kind: 'artist' },
    vocalGender: null,
  });
  lastPickedVoice = $state<{ id: string; name: string } | null>(null);
  pending = $state(false);
  error = $state<unknown>(null);
  private retryAttempt: RetryAttempt | null = null;

  keyFor(body: SunoGenerationCreate): string {
    const canonicalBody = canonical(body);
    if (this.retryAttempt?.body === canonicalBody) return this.retryAttempt.key;
    this.retryAttempt = null;
    return crypto.randomUUID();
  }

  rememberRetryable(key: string, body: SunoGenerationCreate): void {
    this.retryAttempt = { key, body: canonical(body) };
  }

  forgetAttempt(): void {
    this.retryAttempt = null;
  }
}

// Identity registry; form state survives closing and reopening the sheet for the same track.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const forms = new Map<string, SunoGenerateForm>();

export function getSunoGenerateForm(userId: string, trackId: string): SunoGenerateForm {
  const key = `${userId}:${trackId}`;
  let form = forms.get(key);
  if (!form) {
    form = new SunoGenerateForm();
    forms.set(key, form);
  }
  return form;
}

export function clearSunoGenerateFormsForUser(userId: string): void {
  for (const key of forms.keys()) {
    if (key.startsWith(`${userId}:`)) forms.delete(key);
  }
}

export function clearAllSunoGenerateFormsForTesting(): void {
  forms.clear();
}

function modelStorageKey(userId: string): string {
  return `apex:suno-model:v1:${userId}`;
}

export function applyRememberedSunoModel(
  form: SunoGenerateForm,
  userId: string,
  allowedModels: readonly string[],
): void {
  try {
    const model = localStorage.getItem(modelStorageKey(userId));
    if (model && allowedModels.includes(model)) form.values.model = model;
  } catch {
    // localStorage is optional, and a storage failure must not block generation.
  }
}

export function rememberSunoModel(userId: string, model: string | null): void {
  try {
    if (model === null) localStorage.removeItem(modelStorageKey(userId));
    else localStorage.setItem(modelStorageKey(userId), model);
  } catch {
    // localStorage is optional, and a storage failure must not block generation.
  }
}
