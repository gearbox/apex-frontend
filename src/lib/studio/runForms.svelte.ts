import type { RunKind, RunRequest, RunFormValues, StudioRun } from './runs';

function stringValues(values: unknown[]): string[] {
  return values.filter((value): value is string => typeof value === 'string');
}

interface FailedRunSubmission {
  key: string;
  snapshot: string;
  body: RunRequest;
}

interface PendingRunSubmission {
  kind: RunKind;
  /** The form values before the request starts, used to preserve edits made in flight. */
  draft: string;
}

function commonDefaults() {
  return { memoryIds: [] as string[], autoFill: true };
}

export class RunForms {
  plan = $state<RunFormValues['plan']>({
    ...commonDefaults(),
    brief: '',
    language: '',
  });
  lyrics = $state<RunFormValues['lyrics']>({
    ...commonDefaults(),
    brief: '',
    language: '',
    minSyllables: '',
    maxSyllables: '',
    avoidWords: [],
  });
  revise_lyrics = $state<RunFormValues['revise_lyrics']>({
    ...commonDefaults(),
    instruction: '',
    minSyllables: '',
    maxSyllables: '',
    avoidWords: [],
  });
  /** One in-flight submission for this track, shared by every mounted run sheet. */
  pending = $state<PendingRunSubmission | null>(null);
  // Request bookkeeping, never rendered. It stays plain: a `$state` proxy cannot be
  // structured-cloned, and a retried payload is cloned again once the server accepts it.
  private failed: Partial<Record<RunKind, FailedRunSubmission>> = {};
  // This lookup is bookkeeping, not rendered state; keep its insertion order plain and stable.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private accepted = new Map<string, RunRequest>();
  private static readonly MAX_ACCEPTED = 20;

  form(kind: RunKind): RunFormValues[RunKind] {
    return this[kind];
  }

  draftOf(kind: RunKind): string {
    return JSON.stringify($state.snapshot(this[kind]));
  }

  begin(kind: RunKind): PendingRunSubmission {
    if (this.pending) throw new Error('A run submission is already pending for this track');
    this.pending = { kind, draft: this.draftOf(kind) };
    return this.pending;
  }

  settle(): void {
    this.pending = null;
  }

  retry(kind: RunKind, snapshot: string): FailedRunSubmission | undefined {
    const previous = this.failed[kind];
    return previous?.snapshot === snapshot ? previous : undefined;
  }

  invalidateRetry(kind: RunKind): void {
    delete this.failed[kind];
  }

  lastAttempt(kind: RunKind): FailedRunSubmission | undefined {
    return this.failed[kind];
  }

  rememberAccepted(runId: string, body: RunRequest): void {
    // Map.set preserves the insertion order of an existing id, which is acceptance order.
    this.accepted.set(runId, structuredClone(body));
    if (this.accepted.size > RunForms.MAX_ACCEPTED) {
      const oldest = this.accepted.keys().next().value;
      if (oldest !== undefined) this.accepted.delete(oldest);
    }
  }

  restoreForRun(run: Pick<StudioRun, 'id' | 'kind'>): RunRequest | null {
    const body = this.accepted.get(run.id);
    if (!body || body.kind !== run.kind) return null;
    if (body.kind === 'plan') {
      this.plan = {
        ...this.plan,
        brief: body.brief,
        language: body.language ?? '',
        memoryIds: stringValues(body.memory_ids),
        autoFill: body.auto_fill,
      };
    } else if (body.kind === 'lyrics') {
      this.lyrics = {
        ...this.lyrics,
        brief: body.brief ?? '',
        language: body.language ?? '',
        minSyllables: body.line_syllables ? String(body.line_syllables.min) : '',
        maxSyllables: body.line_syllables ? String(body.line_syllables.max) : '',
        avoidWords: stringValues(body.avoid_words ?? []),
        memoryIds: stringValues(body.memory_ids),
        autoFill: body.auto_fill,
      };
    } else {
      this.revise_lyrics = {
        ...this.revise_lyrics,
        instruction: body.instruction,
        minSyllables: body.line_syllables ? String(body.line_syllables.min) : '',
        maxSyllables: body.line_syllables ? String(body.line_syllables.max) : '',
        avoidWords: stringValues(body.avoid_words ?? []),
        memoryIds: stringValues(body.memory_ids),
        autoFill: body.auto_fill,
      };
    }
    delete this.failed[body.kind];
    return structuredClone(body);
  }

  removeMemoryPin(runId: string, kind: RunKind, id: string): void {
    const form = this[kind];
    form.memoryIds = form.memoryIds.filter((memoryId) => memoryId !== id);
    const body = this.accepted.get(runId);
    if (body) body.memory_ids = body.memory_ids.filter((memoryId) => memoryId !== id);
  }

  rememberFailure(kind: RunKind, submission: FailedRunSubmission): void {
    this.failed[kind] = submission;
  }

  clearIfUnchanged(kind: RunKind, draft: string): boolean {
    if (this.draftOf(kind) !== draft) {
      delete this.failed[kind];
      return false;
    }
    this.clear(kind);
    return true;
  }

  private clear(kind: RunKind): void {
    const old = this[kind];
    const common = { memoryIds: [...old.memoryIds], autoFill: old.autoFill };
    if (kind === 'plan') this.plan = { ...common, brief: '', language: '' };
    else if (kind === 'lyrics')
      this.lyrics = {
        ...common,
        brief: '',
        language: '',
        minSyllables: '',
        maxSyllables: '',
        avoidWords: [],
      };
    else
      this.revise_lyrics = {
        ...common,
        instruction: '',
        minSyllables: '',
        maxSyllables: '',
        avoidWords: [],
      };
    delete this.failed[kind];
  }
}

// This is an identity registry, not rendered state; making it reactive would mutate SvelteMap
// while getRunForms runs inside a derived value.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const formsByUserAndTrack = new Map<string, RunForms>();

export function getRunForms(userId: string, trackId: string): RunForms {
  const key = `${userId}:${trackId}`;
  let forms = formsByUserAndTrack.get(key);
  if (!forms) {
    forms = new RunForms();
    formsByUserAndTrack.set(key, forms);
  }
  return forms;
}

export function clearRunFormsForUser(userId: string): void {
  for (const key of formsByUserAndTrack.keys()) {
    if (key.startsWith(`${userId}:`)) formsByUserAndTrack.delete(key);
  }
}

export function clearAllRunFormsForTesting(): void {
  formsByUserAndTrack.clear();
}
