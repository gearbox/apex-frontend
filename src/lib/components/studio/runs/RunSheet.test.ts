import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import type { Component, ComponentProps } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import {
  makeLyricsVersion,
  makeMemory,
  makePlanVersion,
  makeRun,
} from '../../../../mocks/factories/studio';
import { clearAllRunFormsForTesting, getRunForms } from '$lib/studio/runForms.svelte';
import { resetStudioRunsCapability } from '$lib/queries/studioRunsAvailability';
import { studioKeys } from '$lib/queries/studio';
import { clearToasts, toasts } from '$lib/stores/toasts';
import RunSheet from './RunSheet.svelte';

type Props = ComponentProps<typeof RunSheet>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface Submission {
  key: string | null;
  body: Record<string, unknown>;
}

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  clearToasts();
  clearAllRunFormsForTesting();
  resetStudioRunsCapability();
});

/** Answers each submission with the next response and records what was sent. */
function serveSubmissions(...responses: Array<() => Response | Promise<Response>>): Submission[] {
  const received: Submission[] = [];
  server.use(
    http.post(`${BASE}/v1/studio/tracks/t1/runs`, async ({ request }) => {
      received.push({
        key: request.headers.get('Idempotency-Key'),
        body: (await request.json()) as Record<string, unknown>,
      });
      const next = responses[received.length - 1] ?? responses.at(-1);
      return next!();
    }),
  );
  return received;
}

const accepted = () =>
  HttpResponse.json(makeRun({ track_id: 't1', status: 'queued' }), { status: 202 });

const serverError = () =>
  HttpResponse.json(
    { error: 'server_error', message: 'failed', status_code: 500 },
    { status: 500 },
  );

const invalidDocument = (issues: Array<{ path: string; code: string }>) => () =>
  HttpResponse.json(
    { error: 'document_invalid', message: 'Invalid', status_code: 422, detail: { issues } },
    { status: 422 },
  );

function mount(overrides: Partial<Props> = {}) {
  const props: Props = {
    kind: 'plan',
    trackId: 't1',
    trackTitle: 'Song',
    projectId: 'p1',
    artistId: null,
    context: { planVersionId: 'plan-1', lyricsVersionId: 'lyrics-1' },
    currentLyricsVersionId: 'lyrics-1',
    knownVersions: [
      makePlanVersion({ id: 'plan-1', track_id: 't1', version_number: 1 }),
      makeLyricsVersion({ id: 'lyrics-1', track_id: 't1', version_number: 1 }),
    ],
    forms: getRunForms('user-1', 't1'),
    onclose: vi.fn(),
    onrevise: vi.fn(),
    onsuccess: vi.fn(),
    ...overrides,
  };
  const harness = { component: RunSheet as unknown as Component<Props>, client };
  const view = render(QueryHarness<Props>, { props: { ...harness, componentProps: props } });
  return {
    ...view,
    props,
    /** The page owns the sheet's props, so a test can change them while a request is pending. */
    update: (next: Partial<Props>) =>
      view.rerender({ ...harness, componentProps: { ...props, ...next } }),
  };
}

const tab = (name: 'Plan' | 'Lyrics' | 'Revise') =>
  within(screen.getByRole('group', { name: 'Run type' })).getByRole('button', {
    name,
  }) as HTMLButtonElement;

function submitForm(): void {
  const form = screen.getByRole('dialog').querySelector('form')!;
  void fireEvent.submit(form);
}

const field = (label: string | RegExp) =>
  screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;

const type = (label: string | RegExp, value: string) =>
  fireEvent.input(field(label), { target: { value } });

/** The text a screen reader announces for a field's `aria-describedby`. */
function description(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/u)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .join(' ');
}

describe('input version labels', () => {
  it('a label for the current version is seeded and sends no request', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/versions/:id`, () => {
        requests++;
        return HttpResponse.json(makePlanVersion({ id: 'plan-known', version_number: 5 }));
      }),
    );
    mount({
      kind: 'lyrics',
      context: { planVersionId: 'plan-known', lyricsVersionId: null },
      knownVersions: [makePlanVersion({ id: 'plan-known', track_id: 't1', version_number: 5 })],
    });

    expect(await screen.findByText('For plan v5')).toBeTruthy();
    expect(requests).toBe(0);
  });

  it('an unseeded input version shows … until its number arrives, then the number', async () => {
    let release!: (response: Response) => void;
    let started!: () => void;
    const gate = new Promise<Response>((resolve) => (release = resolve));
    const requestStarted = new Promise<void>((resolve) => (started = resolve));
    server.use(
      http.get(`${BASE}/v1/studio/versions/plan-unseeded`, async () => {
        started();
        return gate;
      }),
    );
    mount({
      kind: 'lyrics',
      context: { planVersionId: 'plan-unseeded', lyricsVersionId: null },
      knownVersions: [],
    });
    await requestStarted;

    const pending = screen.getByText('For plan v…');
    expect(pending.getAttribute('aria-busy')).toBe('true');
    release(HttpResponse.json(makePlanVersion({ id: 'plan-unseeded', version_number: 4 })));

    expect(await screen.findByText('For plan v4')).toBeTruthy();
  });

  it('an input version that fails to load shows ? and the sheet still submits', async () => {
    const received = serveSubmissions(accepted);
    server.use(
      http.get(`${BASE}/v1/studio/versions/plan-unavailable`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    const forms = getRunForms('user-1', 't1');
    forms.lyrics.language = 'en';
    const view = mount({
      kind: 'lyrics',
      context: { planVersionId: 'plan-unavailable', lyricsVersionId: null },
      knownVersions: [],
      forms,
    });

    expect(await screen.findByText('For plan v?')).toBeTruthy();
    submitForm();
    await waitFor(() => expect(view.props.onsuccess).toHaveBeenCalledTimes(1));
    expect(received[0]?.body).toMatchObject({
      kind: 'lyrics',
      plan_version_id: 'plan-unavailable',
    });
  });

  it('the plan number is not fetched for a plan run, nor the lyrics number for a lyrics run', async () => {
    const requested: string[] = [];
    server.use(
      http.get(`${BASE}/v1/studio/versions/:id`, ({ params }) => {
        requested.push(String(params.id));
        return HttpResponse.json(
          params.id === 'plan-unseeded'
            ? makePlanVersion({ id: 'plan-unseeded', version_number: 6 })
            : makeLyricsVersion({ id: String(params.id), version_number: 8 }),
        );
      }),
    );
    mount({
      context: { planVersionId: 'plan-unseeded', lyricsVersionId: 'lyrics-unseeded' },
      knownVersions: [],
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(requested).toEqual([]);

    await fireEvent.click(tab('Lyrics'));
    expect(await screen.findByText('For plan v6')).toBeTruthy();
    expect(requested).toEqual(['plan-unseeded']);
  });
});

describe('what a submission sends', () => {
  it('submits the targets and lyrics id shown even if the current lyrics change meanwhile', async () => {
    const received = serveSubmissions(accepted);
    const targets = { sections: ['chorus'], lines: [{ section_id: 'verse', line: 1 }] };
    const view = mount({
      kind: 'revise_lyrics',
      context: { planVersionId: 'plan-1', lyricsVersionId: 'lyrics-1', targets },
    });
    await type(/Revision instruction/u, 'Make it brighter');

    await view.update({ currentLyricsVersionId: 'lyrics-2' });
    expect(screen.getByText(/current lyrics changed/u)).toBeTruthy();
    submitForm();

    await waitFor(() => expect(view.props.onsuccess).toHaveBeenCalledTimes(1));
    expect(received[0]?.body).toMatchObject({ lyrics_version_id: 'lyrics-1', targets });
  });

  it('a late acceptance after the sheet closed clears an unchanged draft and toasts', async () => {
    const gate = deferred<void>();
    const received = serveSubmissions(async () => {
      await gate.promise;
      return accepted();
    });
    const view = mount();
    await type('Brief', 'A plan brief');
    submitForm();
    await waitFor(() => expect(received).toHaveLength(1));
    const forms = view.props.forms;

    view.unmount();
    gate.resolve(undefined);

    await waitFor(() =>
      expect(get(toasts)).toEqual([
        expect.objectContaining({ type: 'success', message: 'Your run was accepted.' }),
      ]),
    );
    expect(view.props.onsuccess).not.toHaveBeenCalled();
    expect(view.props.onclose).not.toHaveBeenCalled();
    expect(forms.plan.brief).toBe('');
    expect(forms.pending).toBeNull();
  });

  it('a deleted input version shows the version message and keeps the sheet', async () => {
    serveSubmissions(() =>
      HttpResponse.json(
        { error: 'lyrics_version_not_found', message: 'missing', status_code: 404 },
        { status: 404 },
      ),
    );
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const view = mount({
      kind: 'revise_lyrics',
      context: {
        planVersionId: 'plan-1',
        lyricsVersionId: 'lyrics-1',
        targets: { sections: ['verse'], lines: [] },
      },
    });
    await type('Revision instruction', 'Make this verse brighter');
    submitForm();

    expect(
      await screen.findByText('This version no longer exists. The track was refreshed.'),
    ).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(view.props.onclose).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.track('t1'), exact: true });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.versions('t1', 'plan') });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.versions('t1', 'lyrics') });
  });
});

describe('idempotency', () => {
  it('pending is released after a failed submission and the retry keeps the same key', async () => {
    const received = serveSubmissions(() => HttpResponse.error(), accepted);
    const view = mount();
    await type('Brief', 'A plan brief');
    submitForm();
    await screen.findByRole('alert');
    expect(view.props.forms.pending).toBeNull();

    submitForm();

    await waitFor(() => expect(view.props.onsuccess).toHaveBeenCalledTimes(1));
    expect(received).toHaveLength(2);
    expect(received[1]).toEqual(received[0]);
    expect(view.props.onclose).toHaveBeenCalledTimes(1);
    expect(view.props.forms.plan.brief).toBe('');
    expect(view.props.forms.pending).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('editing after a failure mints a new key', async () => {
    const received = serveSubmissions(() => HttpResponse.error(), accepted);
    const view = mount();
    await type('Brief', 'A plan brief');
    submitForm();
    await screen.findByRole('alert');

    await type('Brief', 'A better plan brief');
    submitForm();

    await waitFor(() => expect(view.props.onsuccess).toHaveBeenCalledTimes(1));
    expect(received[1]?.key).toBeTruthy();
    expect(received[1]?.key).not.toBe(received[0]?.key);
    expect(received[1]?.body).toMatchObject({ brief: 'A better plan brief' });
  });
});

describe('a submission belongs to the kind it was made for', () => {
  function pendingSubmission(response: () => Response) {
    const gate = deferred<void>();
    const received = serveSubmissions(async () => {
      await gate.promise;
      return response();
    });
    const forms = getRunForms('user-1', 't1');
    forms.lyrics.brief = 'My lyrics draft';
    forms.lyrics.language = 'en';
    const view = mount({ forms });
    return { view, forms, received, release: () => gate.resolve(undefined) };
  }

  it("switching tabs during a pending submit clears only the submitted kind's draft", async () => {
    const { view, forms, received, release } = pendingSubmission(accepted);
    await type('Brief', 'A plan brief');
    submitForm();
    await waitFor(() => expect(received).toHaveLength(1));

    // The tabs are disabled, so the switch comes from the page, which also owns the kind.
    await view.update({ kind: 'lyrics' });
    expect(tab('Lyrics').getAttribute('aria-pressed')).toBe('true');
    release();

    await waitFor(() => expect(view.props.onsuccess).toHaveBeenCalledTimes(1));
    expect(forms.lyrics.brief).toBe('My lyrics draft');
    expect(forms.plan.brief).toBe('');
    expect(forms.restoreForRun({ id: 'run_mock_001', kind: 'lyrics' })).toBeNull();
    expect(forms.restoreForRun({ id: 'run_mock_001', kind: 'plan' })).toMatchObject({
      kind: 'plan',
    });
  });

  it('locks every control and the kind tabs while a submission is pending', async () => {
    const gate = deferred<void>();
    const received = serveSubmissions(async () => {
      await gate.promise;
      return accepted();
    });
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-1/memories`, () =>
        HttpResponse.json({
          items: [makeMemory({ id: 'memory-1', artist_id: 'artist-1', title: 'Pinned memory' })],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    const forms = getRunForms('user-1', 't1');
    forms.lyrics.language = 'en';
    const view = mount({ kind: 'lyrics', artistId: 'artist-1', forms });
    await screen.findByText('Pinned memory');
    await type(/Brief/u, 'A lyrics brief');
    submitForm();
    await waitFor(() => expect(received).toHaveLength(1));

    const form = screen.getByRole('dialog').querySelector('form')!;
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect(form.querySelector('fieldset')?.disabled).toBe(true);
    for (const control of form.querySelectorAll('input, textarea, button')) {
      expect(control.matches(':disabled')).toBe(true);
    }
    for (const name of ['Plan', 'Lyrics', 'Revise'] as const) expect(tab(name).disabled).toBe(true);

    gate.resolve(undefined);
    await waitFor(() => expect(view.props.forms.pending).toBeNull());
  });

  it('a sheet mounted during a pending submission is locked and shows Submitting', async () => {
    const gate = deferred<void>();
    const received = serveSubmissions(async () => {
      await gate.promise;
      return accepted();
    });
    const first = mount();
    const forms = first.props.forms;
    await type('Brief', 'A plan brief');
    submitForm();
    await waitFor(() => expect(received).toHaveLength(1));
    first.unmount();

    const second = mount({ forms });
    const submitButton = screen.getByRole('button', { name: 'Submitting…' }) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(true);
    expect((screen.getByLabelText('Brief') as HTMLTextAreaElement).matches(':disabled')).toBe(true);
    expect(forms.pending).not.toBeNull();

    gate.resolve(undefined);
    await waitFor(() => expect(forms.pending).toBeNull());
    second.unmount();
  });

  it('an edit made outside the sheet during a pending submission survives acceptance', async () => {
    const gate = deferred<void>();
    const received = serveSubmissions(async () => {
      await gate.promise;
      return accepted();
    });
    const view = mount();
    const forms = view.props.forms;
    await type('Brief', 'Submitted brief');
    submitForm();
    await waitFor(() => expect(received).toHaveLength(1));
    forms.plan.brief = 'Edit from another entry point';

    gate.resolve(undefined);

    await waitFor(() => expect(view.props.onsuccess).toHaveBeenCalledTimes(1));
    expect(forms.plan.brief).toBe('Edit from another entry point');
    expect(forms.pending).toBeNull();
  });

  it('a validation error does not leave the form locked', async () => {
    const forms = getRunForms('user-validation', 't1');
    const view = mount({ kind: 'lyrics', forms });
    submitForm();

    await screen.findByRole('alert');
    expect(forms.pending).toBeNull();
    expect(screen.getByRole('button', { name: 'Write lyrics' }).matches(':disabled')).toBe(false);
    expect(view.props.onclose).not.toHaveBeenCalled();
  });

  it('a failed submission is remembered under the submitted kind', async () => {
    const { view, forms, received, release } = pendingSubmission(serverError);
    await type('Brief', 'A plan brief');
    submitForm();
    await waitFor(() => expect(received).toHaveLength(1));
    await view.update({ kind: 'lyrics' });
    release();

    await screen.findByRole('alert');
    expect(forms.lastAttempt('plan')?.key).toBe(received[0]?.key);
    expect(forms.lastAttempt('lyrics')).toBeUndefined();
  });
});

describe('drafts', () => {
  it("Try again opens with the failed run's inputs", async () => {
    serveSubmissions(() =>
      HttpResponse.json(makeRun({ track_id: 't1', kind: 'lyrics', status: 'queued' }), {
        status: 202,
      }),
    );
    const first = mount({
      kind: 'lyrics',
      context: { planVersionId: 'plan-1', lyricsVersionId: null },
    });
    await type(/^Brief/u, 'A hopeful chorus');
    await type('Language tag', 'sr');
    await type('Minimum syllables per line', '5');
    await type('Maximum syllables per line', '9');
    await type('Words to avoid', 'rain');
    await fireEvent.keyDown(field('Words to avoid'), { key: 'Enter' });
    submitForm();
    await waitFor(() => expect(first.props.onsuccess).toHaveBeenCalledTimes(1));
    first.unmount();
    expect(first.props.forms.lyrics.brief).toBe('');

    // What the track page does when the accepted run later fails and the user picks Try again.
    const acceptedRun = (first.props.onsuccess as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(acceptedRun).toBeTruthy();
    first.props.forms.restoreForRun(acceptedRun);
    mount({ kind: 'lyrics', context: { planVersionId: 'plan-1', lyricsVersionId: null } });

    expect(field(/^Brief/u).value).toBe('A hopeful chorus');
    expect(field('Language tag').value).toBe('sr');
    expect(field('Minimum syllables per line').value).toBe('5');
    expect(field('Maximum syllables per line').value).toBe('9');
    expect(screen.getByRole('button', { name: 'Remove rain' })).toBeTruthy();
  });
});

describe('server issues', () => {
  function serveMemories(): void {
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-1/memories`, () =>
        HttpResponse.json({
          items: [
            makeMemory({ id: 'memory-1', artist_id: 'artist-1', title: 'Pinned memory' }),
            makeMemory({ id: 'memory-2', artist_id: 'artist-1', title: 'Other memory' }),
          ],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
  }

  function mountLyricsWithPins() {
    serveMemories();
    const forms = getRunForms('user-1', 't1');
    Object.assign(forms.lyrics, {
      language: 'en',
      brief: 'A brief',
      avoidWords: ['rain', 'sun'],
      memoryIds: ['memory-1'],
    });
    return mount({ kind: 'lyrics', artistId: 'artist-1', forms });
  }

  const row = (title: string) => screen.getByText(title).closest('li')!;

  it('422 issues land on brief, avoid_words[1] and the pinned memory row', async () => {
    serveSubmissions(
      invalidDocument([
        { path: 'brief', code: 'too_long_after_normalization' },
        { path: 'avoid_words[1]', code: 'reserved_characters' },
        { path: 'memory_ids[0]', code: 'memory_archived' },
      ]),
    );
    mountLyricsWithPins();
    await screen.findByText('Pinned memory');
    submitForm();

    await waitFor(() => expect(field(/^Brief/u).getAttribute('aria-invalid')).toBe('true'));
    expect(description(field(/^Brief/u))).toBe('This value is longer than allowed.');
    // The tag list shares the field's label, so the input is addressed by role.
    const avoidWords = screen.getByRole('textbox', { name: 'Words to avoid' });
    expect(avoidWords.getAttribute('aria-invalid')).toBe('true');
    expect(description(avoidWords)).toContain('Tag 2:');
    expect(row('Pinned memory').textContent).toContain(
      'This pinned memory is no longer active or available.',
    );
    expect(row('Other memory').textContent).not.toContain('no longer active');
    // Each issue is shown once, where it belongs: nothing is left over for a summary.
    expect(screen.queryByText('Brief:')).toBeNull();
    expect(screen.getAllByText('This value is longer than allowed.')).toHaveLength(1);
  });

  it('a picker-wide memory issue is not repeated on unpinned rows', async () => {
    serveSubmissions(invalidDocument([{ path: 'memory_ids', code: 'memories_over_budget' }]));
    mountLyricsWithPins();
    await screen.findByText('Pinned memory');
    submitForm();

    await screen.findByRole('alert');
    expect(screen.getAllByText(/memories exceed the model budget/iu)).toHaveLength(1);
    expect(row('Other memory').textContent).not.toMatch(/exceed the model budget/iu);
  });

  it('instruction, syllable and target issues land on their controls', async () => {
    serveSubmissions(
      invalidDocument([
        { path: 'instruction', code: 'empty_after_normalization' },
        { path: 'line_syllables', code: 'syllable_range_inverted' },
        { path: 'targets.lines[0]', code: 'line_out_of_range' },
      ]),
    );
    const forms = getRunForms('user-1', 't1');
    forms.revise_lyrics.instruction = 'Brighter';
    mount({
      kind: 'revise_lyrics',
      forms,
      context: {
        planVersionId: 'plan-1',
        lyricsVersionId: 'lyrics-1',
        targets: { sections: [], lines: [{ section_id: 'verse', line: 9 }] },
      },
    });
    submitForm();

    const instruction = () => field(/Revision instruction/u);
    await waitFor(() => expect(instruction().getAttribute('aria-invalid')).toBe('true'));
    expect(description(instruction())).toBeTruthy();
    expect(field('Minimum syllables per line').getAttribute('aria-invalid')).toBe('true');
    expect(field('Maximum syllables per line').getAttribute('aria-invalid')).toBe('true');
    const targets = screen.getByRole('group', { name: 'Revision targets' });
    expect(within(targets).getByRole('alert').textContent?.trim()).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(3);
  });

  it('keeps an issue with no field of its own in the summary', async () => {
    serveSubmissions(
      invalidDocument([{ path: 'plan_version_id', code: 'plan_has_no_vocal_sections' }]),
    );
    mountLyricsWithPins();
    submitForm();

    expect((await screen.findByRole('alert')).textContent).toContain('For plan v1');
  });

  it('lyrics.* shows the fix-first message with Edit', async () => {
    serveSubmissions(
      invalidDocument([{ path: 'lyrics.sections[0].lines[0]', code: 'line_too_long' }]),
    );
    const forms = getRunForms('user-1', 't1');
    forms.revise_lyrics.instruction = 'Brighter';
    mount({
      kind: 'revise_lyrics',
      forms,
      context: {
        planVersionId: 'plan-1',
        lyricsVersionId: 'lyrics-1',
        targets: { sections: ['verse'], lines: [] },
      },
    });
    submitForm();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('These lyrics are no longer valid');
    expect(within(alert).getByRole('link', { name: 'Edit lyrics' }).getAttribute('href')).toBe(
      '/app/studio/p1/tracks/t1/edit',
    );
  });
});
