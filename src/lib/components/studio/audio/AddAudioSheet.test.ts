import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { UploadResponse } from '$lib/api/upload';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { makeAudioMediaObject } from '../../../../mocks/factories/media';
import {
  makeLyricsVersion,
  makePlanVersion,
  makeSunoAccount,
  makeTrackAudio,
  makeTrackDetail,
  makeSunoImportOut,
} from '../../../../mocks/factories/studio';
import { AddAudioFlow } from '$lib/studio/addAudioFlow.svelte';
import { SunoDownloadFlow, type SunoDownloadDeps } from '$lib/studio/sunoDownloadFlow.svelte';
import { SunoGenerateForm } from '$lib/studio/sunoGenerateForm.svelte';
import { EMPTY_SUNO_OPTIONS } from '$lib/studio/sunoOptions';
import type { SunoImportResponse } from '$lib/queries/sunoLink';
import { setSunoMockState } from '../../../../mocks/handlers/integrations';
import { beginAuthTransition } from '$lib/stores/auth';
import { ApiRequestError } from '$lib/api/errors';
import { libraryKeys, projectKeys } from '$lib/queries/library';
import { storageKeys } from '$lib/queries/storage';
import * as m from '$paraglide/messages';

const mocks = vi.hoisted(() => ({
  uploadMedia: vi.fn(),
  attachAudio: vi.fn(),
  setCurrentAudio: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('$lib/api/upload', () => ({ uploadMedia: mocks.uploadMedia }));
vi.mock('$lib/queries/studioTrackAudio', () => ({
  attachAudioMutationOptions: () => ({ mutationFn: mocks.attachAudio }),
  setCurrentAudioMutationOptions: () => ({ mutationFn: mocks.setCurrentAudio }),
}));
vi.mock('$lib/stores/toasts', () => ({ addToast: mocks.addToast }));

import AddAudioSheet from './AddAudioSheet.svelte';

afterEach(() => {
  cleanup();
  setSunoMockState(null);
});
beforeEach(() => vi.clearAllMocks());

function mount(
  options: {
    onclose?: () => void;
    onadded?: (audio: ReturnType<typeof makeTrackAudio>) => void;
    flow?: AddAudioFlow;
    track?: ReturnType<typeof makeTrackDetail>;
    suno?: boolean;
    sunoFlow?: SunoDownloadFlow;
    sunoActive?: boolean;
    sunoDeps?: SunoDownloadDeps;
    connectBlocked?: () => boolean;
    props?: Record<string, unknown>;
  } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const componentProps = {
    trackId: 'track-a',
    projectId: 'project-a',
    track: options.track ?? makeTrackDetail(),
    flow: options.flow ?? new AddAudioFlow(),
    onclose: options.onclose ?? vi.fn(),
    onadded: options.onadded ?? vi.fn(),
    ...(options.suno
      ? {
          connection: options.sunoActive ? 'active' : 'not_connected',
          sunoFlow: options.sunoFlow ?? new SunoDownloadFlow(),
          sunoDeps: () =>
            options.sunoDeps ?? {
              importSong: vi.fn(),
              keepSong: vi.fn(),
              setCurrent: vi.fn(),
              wait: vi.fn(),
            },
          ...(options.connectBlocked ? { connectBlocked: options.connectBlocked } : {}),
        }
      : {}),
    ...options.props,
  };
  const view = render(QueryHarness, {
    props: {
      component: AddAudioSheet as Component<object>,
      componentProps,
      client,
    },
  });
  return {
    ...view,
    client,
    update: (nextProps: Record<string, unknown>) =>
      view.rerender({
        component: AddAudioSheet as Component<object>,
        componentProps: { ...componentProps, ...nextProps },
        client,
      }),
  };
}

function uploaded(id = 'upload-a') {
  return {
    id,
    filename: 'take.mp3',
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    media: makeAudioMediaObject(id),
  };
}

async function selectAudioFile(container: HTMLElement) {
  await fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(['bytes'], 'take.mp3', { type: 'audio/mpeg' })] },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe('AddAudioSheet', () => {
  it('no Suno tab when off', () => {
    const { client } = mount();
    expect(screen.queryByRole('tab', { name: 'From Suno' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Generate with Suno' })).toBeNull();
    client.clear();
  });

  it('?suno=add return keeps the Suno tab while the connection loads', async () => {
    const { client, update } = mount({
      suno: true,
      props: { initialSource: 'suno', connection: 'loading' },
    });
    expect(screen.getByRole('status').textContent).toBe(m.common_loading());
    await update({ connection: 'active' });
    expect(screen.getByRole('tab', { name: 'From Suno' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    client.clear();
  });

  it('?suno=generate return keeps the Generate tab while the account loads', async () => {
    const generatedProps = {
      initialSource: 'generate',
      generationState: 'loading',
      userId: 'user-a',
      account: {
        data: makeSunoAccount(),
        error: null,
        isPending: false,
        isRefetchError: false,
        refetch: vi.fn(),
      },
      generateForm: new SunoGenerateForm(),
      generateSnapshot: {
        pair: { planVersionId: 'plan-a', lyricsVersionId: null },
        planVersionNumber: 1,
        lyricsVersionNumber: null,
        instrumental: false,
        planOptions: EMPTY_SUNO_OPTIONS,
        artistVoiceId: 'voice-1',
      },
      submitGeneration: vi.fn(),
    };
    const { client, update } = mount({ props: generatedProps });
    expect(screen.getByRole('status').textContent).toBe(m.common_loading());
    await update({ generationState: 'ready' });
    expect(
      screen.getByRole('tab', { name: 'Generate with Suno' }).getAttribute('aria-selected'),
    ).toBe('true');
    client.clear();
  });

  it('falls back to Upload once Suno resolves off', async () => {
    const generatedProps = {
      generationState: 'ready',
      userId: 'user-a',
      account: {
        data: makeSunoAccount(),
        error: null,
        isPending: false,
        isRefetchError: false,
        refetch: vi.fn(),
      },
      generateForm: new SunoGenerateForm(),
      generateSnapshot: {
        pair: { planVersionId: 'plan-a', lyricsVersionId: null },
        planVersionNumber: 1,
        lyricsVersionNumber: null,
        instrumental: false,
        planOptions: EMPTY_SUNO_OPTIONS,
        artistVoiceId: 'voice-1',
      },
      submitGeneration: vi.fn(),
    };
    const { client, update } = mount({
      suno: true,
      props: { ...generatedProps, initialSource: 'suno', connection: 'loading' },
    });
    await update({ connection: 'off' });
    expect(screen.getByRole('tab', { name: 'Upload' }).getAttribute('aria-selected')).toBe('true');
    client.clear();
  });

  it('shows a loading status while the requested tab resolves', () => {
    const { client, container } = mount({
      props: {
        initialSource: 'generate',
        generationState: 'loading',
        userId: 'user-a',
        account: {
          data: makeSunoAccount(),
          error: null,
          isPending: true,
          isRefetchError: false,
          refetch: vi.fn(),
        },
        generateForm: new SunoGenerateForm(),
        generateSnapshot: {
          pair: { planVersionId: 'plan-a', lyricsVersionId: null },
          planVersionNumber: 1,
          lyricsVersionNumber: null,
          instrumental: false,
          planOptions: EMPTY_SUNO_OPTIONS,
          artistVoiceId: 'voice-1',
        },
        submitGeneration: vi.fn(),
      },
    });
    expect(screen.getByRole('status').textContent).toBe(m.common_loading());
    expect(container.querySelector('#audio-panel-upload')?.hasAttribute('hidden')).toBe(true);
    client.clear();
  });

  it('keeps a keep credit prompt in the panel instead of switching the sheet to Suno', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const flow = new SunoDownloadFlow();
    flow.phase = 'needs_credit';
    flow.request = {
      kind: 'keep',
      trackTitle: 'Track',
      song: { id: 'song-1', title: 'Song', imageUrl: null, durationMs: null },
      generationId: 'generation-1',
      timing: true,
      makeCurrent: false,
    };
    const { client } = mount({ suno: true, sunoActive: true, sunoFlow: flow });
    expect(screen.getByRole('tab', { name: 'Upload' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    expect(await screen.findByText(m.suno_keep_another_in_progress())).toBeTruthy();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    client.clear();
  });

  it('late Suno result only toasts', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const pending = deferred<SunoImportResponse>();
    const onadded = vi.fn();
    const deps: SunoDownloadDeps = {
      importSong: () => pending.promise,
      keepSong: vi.fn(),
      setCurrent: vi.fn(),
      wait: vi.fn(),
    };
    const { client, unmount } = mount({ suno: true, sunoActive: true, onadded, sunoDeps: deps });
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    await fireEvent.click(await screen.findByText('Suno song 1'));
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Make it the current audio' }));
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    unmount();
    pending.resolve({ status: 201, result: makeSunoImportOut() });
    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'success',
          message: expect.stringContaining('First track'),
        }),
      ),
    );
    expect(onadded).not.toHaveBeenCalled();
    client.clear();
  });

  it('does not toast an import result after the auth session changes', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const pending = deferred<SunoImportResponse>();
    const onadded = vi.fn();
    const sunoFlow = new SunoDownloadFlow();
    const deps: SunoDownloadDeps = {
      importSong: () => pending.promise,
      keepSong: vi.fn(),
      setCurrent: vi.fn(),
      wait: vi.fn(),
    };
    const { client } = mount({ suno: true, sunoActive: true, onadded, sunoFlow, sunoDeps: deps });
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    await fireEvent.click(await screen.findByText('Suno song 1'));
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Make it the current audio' }));
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    beginAuthTransition();
    pending.resolve({ status: 201, result: makeSunoImportOut() });
    await waitFor(() => expect(sunoFlow.phase).toBe('idle'));
    expect(mocks.addToast).not.toHaveBeenCalled();
    expect(onadded).not.toHaveBeenCalled();
    client.clear();
  });

  it('keeps the imported version and reports a failure to set it current', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const onadded = vi.fn();
    const deps: SunoDownloadDeps = {
      importSong: vi.fn().mockResolvedValue({ status: 201, result: makeSunoImportOut() }),
      keepSong: vi.fn(),
      setCurrent: vi.fn().mockRejectedValue(new Error('failed')),
      wait: vi.fn(),
    };
    const { client } = mount({ suno: true, sunoActive: true, onadded, sunoDeps: deps });
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    await fireEvent.click(await screen.findByText('Suno song 1'));
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    await waitFor(() => expect(onadded).toHaveBeenCalledOnce());
    expect(mocks.addToast).toHaveBeenCalledWith({
      type: 'error',
      message: m.studio_audio_current_failed(),
    });
    expect(deps.setCurrent).toHaveBeenCalledOnce();
    client.clear();
  });

  it('reopened sheet shows the running import', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const sunoFlow = new SunoDownloadFlow();
    const pending = deferred<SunoImportResponse>();
    void sunoFlow.start(
      {
        kind: 'import',
        trackTitle: 'Track',
        song: { id: 'song', title: 'Running song', imageUrl: null, durationMs: 1000 },
        documents: 'none',
        timing: false,
        makeCurrent: false,
      },
      { importSong: () => pending.promise, keepSong: vi.fn(), setCurrent: vi.fn(), wait: vi.fn() },
    );
    const { client } = mount({ suno: true, sunoActive: true, sunoFlow });
    expect(screen.getByRole('tab', { name: 'From Suno' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(await screen.findByText('Running song')).toBeTruthy();
    expect(screen.getByText(/Importing: downloading/)).toBeTruthy();
    client.clear();
  });

  it('source tabs keyboard: arrows and Home/End select their associated panels', async () => {
    const { client } = mount({ suno: true });
    const upload = screen.getByRole('tab', { name: 'Upload' });
    const suno = screen.getByRole('tab', { name: 'From Suno' });
    upload.focus();
    await fireEvent.keyDown(upload, { key: 'ArrowRight' });
    expect(suno.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(suno);
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(suno.id);
    await fireEvent.keyDown(suno, { key: 'Home' });
    expect(upload.getAttribute('aria-selected')).toBe('true');
    client.clear();
  });

  it('credit dialog keeps Tab and Escape inside it', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const onclose = vi.fn();
    const importSong = vi.fn().mockRejectedValue(
      new ApiRequestError({
        error: 'suno_download_requires_credit',
        message: 'Credit required',
        status_code: 409,
        detail: { download_credits_remaining: 4 },
      }),
    );
    const { client } = mount({
      suno: true,
      sunoActive: true,
      onclose,
      sunoDeps: { importSong, keepSong: vi.fn(), setCurrent: vi.fn(), wait: vi.fn() },
    });
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    await fireEvent.click(await screen.findByText('Suno song 1'));
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    const dialog = await screen.findByRole('dialog', { name: m.suno_credit_title() });
    const confirm = within(dialog).getByRole('button', { name: m.suno_credit_confirm() });
    const cancel = within(dialog).getByRole('button', { name: m.common_cancel() });

    confirm.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    confirm.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(confirm);

    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    cancel.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });

  it('leave dialog Escape does not close the sheet', async () => {
    const onclose = vi.fn();
    const { client } = mount({
      suno: true,
      onclose,
      connectBlocked: () => true,
    });
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Connect Suno' }));
    const dialog = await screen.findByRole('dialog', { name: m.suno_leave_title() });
    const cancel = within(dialog).getByRole('button', { name: m.common_cancel() });
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });

    cancel.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });

  it('credit dialog is never inside a hidden panel', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const pending = deferred<SunoImportResponse>();
    const sunoFlow = new SunoDownloadFlow();
    const { client } = mount({
      suno: true,
      sunoActive: true,
      sunoFlow,
      sunoDeps: {
        importSong: () => pending.promise,
        keepSong: vi.fn(),
        setCurrent: vi.fn(),
        wait: vi.fn(),
      },
    });
    await fireEvent.click(screen.getByRole('tab', { name: 'From Suno' }));
    await fireEvent.click(await screen.findByText('Suno song 1'));
    await fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    await fireEvent.click(screen.getByRole('tab', { name: 'Upload' }));

    pending.reject(
      new ApiRequestError({
        error: 'suno_download_requires_credit',
        message: 'Credit required',
        status_code: 409,
        detail: { download_credits_remaining: 4 },
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: m.suno_credit_title() });
    expect(dialog.closest('[hidden]')).toBeNull();
    expect(screen.getByRole('tab', { name: 'From Suno' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    client.clear();
  });

  it('Tab wraps at the last visible control while the Suno panel is hidden', async () => {
    const { client, container } = mount({ suno: true });
    await fireEvent.click(screen.getByRole('tab', { name: 'Upload' }));

    const uploadPanel = container.querySelector<HTMLElement>('#audio-panel-upload')!;
    const focusable = uploadPanel.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    );
    const lastVisible = focusable.item(focusable.length - 1);
    const sheet = screen.getByRole('dialog', { name: m.studio_audio_add_title() });
    const firstVisible = sheet.querySelector<HTMLElement>('button:not([disabled])')!;
    lastVisible.focus();

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    lastVisible.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(firstVisible);
    client.clear();
  });

  async function failedFlow() {
    const flow = new AddAudioFlow();
    await flow.submit(
      {
        file: new File(['bytes'], 'take.mp3', { type: 'audio/mpeg' }),
        label: 'Take one',
        link: { planVersionId: 'plan-old', lyricsVersionId: 'lyrics-old' },
        linkSnapshot: {
          planVersionId: 'plan-old',
          lyricsVersionId: 'lyrics-old',
          planVersionNumber: 2,
          lyricsVersionNumber: 1,
        },
        makeCurrent: true,
      },
      {
        upload: async () => uploaded(),
        attach: async () => {
          throw new ApiRequestError({
            error: 'document_invalid',
            message: 'Invalid label',
            status_code: 422,
            detail: { issues: [{ path: 'label', code: 'too_long_after_normalization' }] },
          });
        },
        setCurrent: async () => undefined,
      },
    );
    return flow;
  }

  it('a reopened failed sheet shows the label that was sent', async () => {
    const flow = await failedFlow();
    const { client, container } = mount({ flow });

    expect((screen.getByLabelText(m.studio_audio_label()) as HTMLInputElement).value).toBe(
      'Take one',
    );
    expect(container.textContent).toContain('take.mp3');
    expect(
      (
        screen.getByRole('button', {
          name: m.studio_audio_try_attach_again(),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    client.clear();
  });

  it('a reopened failed sheet shows the snapshot link and make-current choices', async () => {
    const flow = await failedFlow();
    const track = makeTrackDetail({
      current_plan: makePlanVersion({ id: 'plan-new', version_number: 9 }),
      current_plan_version_id: 'plan-new',
      current_lyrics: makeLyricsVersion({ id: 'lyrics-new', version_number: 8 }),
      current_lyrics_version_id: 'lyrics-new',
      current_audio: makeTrackAudio({ id: 'audio-current' }),
    });
    const { client } = mount({ flow, track });

    expect(
      (
        screen.getByRole('checkbox', {
          name: m.studio_audio_link_song({ plan: '2', lyrics: '1' }),
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(
      (
        screen.getByRole('checkbox', {
          name: m.studio_audio_make_current_on_add(),
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(
      screen.queryByRole('checkbox', {
        name: m.studio_audio_link_song({ plan: '9', lyrics: '8' }),
      }),
    ).toBeNull();
    client.clear();
  });

  it('keeps the typed label when the viewport changes', async () => {
    const { client, getByLabelText } = mount();
    const label = getByLabelText(m.studio_audio_label()) as HTMLInputElement;
    await fireEvent.input(label, { target: { value: 'Quiet bridge take' } });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 480 });
    await fireEvent(window, new Event('resize'));
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    await fireEvent(window, new Event('resize'));
    expect(label.value).toBe('Quiet bridge take');
    client.clear();
  });

  it('does not abort on close and only toasts after an upload finishes late', async () => {
    const upload = deferred<{
      id: string;
      filename: string;
      created_at: string;
      expires_at: string;
      media: ReturnType<typeof makeAudioMediaObject>;
    }>();
    let signal: AbortSignal | undefined;
    mocks.uploadMedia.mockImplementation((_file: File, options: { signal: AbortSignal }) => {
      signal = options.signal;
      return upload.promise;
    });
    mocks.attachAudio.mockResolvedValue(makeTrackAudio({ id: 'audio-late', version_number: 2 }));
    mocks.setCurrentAudio.mockResolvedValue(undefined);
    const onclose = vi.fn();
    const onadded = vi.fn();
    const view = mount({ onclose, onadded });
    const invalidate = vi.spyOn(view.client, 'invalidateQueries').mockResolvedValue(undefined);

    await fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: { files: [new File(['bytes'], 'take.mp3', { type: 'audio/mpeg' })] },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await waitFor(() => expect(mocks.uploadMedia).toHaveBeenCalledOnce());
    expect(signal?.aborted).toBe(false);

    await fireEvent.click(screen.getByRole('button', { name: m.common_close() }));
    expect(onclose).toHaveBeenCalledOnce();
    view.unmount();
    expect(signal?.aborted).toBe(false);

    upload.resolve({
      id: 'upload-late',
      filename: 'take.mp3',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      media: makeAudioMediaObject('upload-late'),
    });
    await waitFor(() => expect(mocks.addToast).toHaveBeenCalledOnce());
    expect(mocks.attachAudio).toHaveBeenCalledOnce();
    expect(mocks.setCurrentAudio).toHaveBeenCalledOnce();
    expect(onadded).not.toHaveBeenCalled();
    expect(mocks.addToast.mock.calls[0][0]).toMatchObject({ type: 'success' });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      libraryKeys.lists(),
      projectKeys.all,
      storageKeys.all,
    ]);
    view.client.clear();
  });

  it('a successful upload invalidates library, projects and storage', async () => {
    mocks.uploadMedia.mockResolvedValue(uploaded());
    mocks.attachAudio.mockResolvedValue(makeTrackAudio({ id: 'audio-uploaded' }));
    mocks.setCurrentAudio.mockResolvedValue(undefined);
    const view = mount();
    const invalidate = vi.spyOn(view.client, 'invalidateQueries').mockResolvedValue(undefined);

    await selectAudioFile(view.container);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await waitFor(() => expect(mocks.addToast).toHaveBeenCalled());

    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      libraryKeys.lists(),
      projectKeys.all,
      storageKeys.all,
    ]);
    view.client.clear();
  });

  it('an upload followed by a failed attach still invalidates the library', async () => {
    mocks.uploadMedia.mockResolvedValue(uploaded());
    mocks.attachAudio.mockRejectedValue(new Error('temporary attach failure'));
    const view = mount();
    const invalidate = vi.spyOn(view.client, 'invalidateQueries').mockResolvedValue(undefined);

    await selectAudioFile(view.container);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await screen.findByRole('button', { name: m.studio_audio_try_attach_again() });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: libraryKeys.lists() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: projectKeys.all });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: storageKeys.all });
    view.client.clear();
  });

  it('reopening after a set-current failure shows a clean form', async () => {
    const flow = new AddAudioFlow();
    const onclose = vi.fn();
    mocks.uploadMedia.mockResolvedValue(uploaded());
    mocks.attachAudio.mockResolvedValue(makeTrackAudio({ id: 'audio-current-failed' }));
    mocks.setCurrentAudio.mockRejectedValue(new Error('set-current failed'));
    const first = mount({ flow, onclose });

    await selectAudioFile(first.container);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(flow.phase).toBe('idle');
    expect(flow.error).toBeNull();
    first.unmount();

    const reopened = mount({ flow });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: m.studio_audio_add() })).toBeTruthy();
    reopened.client.clear();
  });

  it('reopening after a failed upload shows a clean form', async () => {
    const flow = new AddAudioFlow();
    mocks.uploadMedia.mockRejectedValue(new Error('upload failed'));
    const first = mount({ flow });

    await selectAudioFile(first.container);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await screen.findByRole('alert');
    expect(flow.phase).toBe('idle');
    expect(flow.error).toBeInstanceOf(Error);
    first.unmount();

    const reopened = mount({ flow });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(flow.error).toBeNull();
    reopened.client.clear();
  });

  it('reopening during an upload shows its progress', async () => {
    const flow = new AddAudioFlow();
    const upload = deferred<UploadResponse>();
    mocks.uploadMedia.mockReturnValue(upload.promise);
    mocks.attachAudio.mockResolvedValue(makeTrackAudio({ id: 'audio-late' }));
    mocks.setCurrentAudio.mockResolvedValue(undefined);
    const first = mount({ flow });

    await selectAudioFile(first.container);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await waitFor(() => expect(flow.phase).toBe('uploading'));
    first.unmount();

    const reopened = mount({ flow });
    expect(screen.getByRole('progressbar', { name: m.studio_audio_uploading() })).toBeTruthy();
    expect(flow.busy).toBe(true);

    upload.resolve(uploaded('upload-late'));
    await waitFor(() => expect(flow.phase).toBe('idle'));
    reopened.client.clear();
  });

  it('reopening after an attach failure keeps Try again', async () => {
    const flow = new AddAudioFlow();
    mocks.uploadMedia.mockResolvedValue(uploaded());
    mocks.attachAudio.mockRejectedValue(new Error('attach failed'));
    const first = mount({ flow });

    await selectAudioFile(first.container);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await screen.findByRole('button', { name: m.studio_audio_try_attach_again() });
    expect(flow.phase).toBe('attach_failed');
    first.unmount();

    const reopened = mount({ flow });
    expect(screen.getByRole('button', { name: m.studio_audio_try_attach_again() })).toBeTruthy();
    expect(flow.phase).toBe('attach_failed');
    reopened.client.clear();
  });
});
