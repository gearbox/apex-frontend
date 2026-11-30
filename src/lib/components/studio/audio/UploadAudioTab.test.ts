import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import {
  AddAudioFlow,
  type AddAudioDeps,
  type AddAudioRequest,
} from '$lib/studio/addAudioFlow.svelte';
import { ApiRequestError } from '$lib/api/errors';
import { makeAudioMediaObject } from '../../../../mocks/factories/media';
import { makeTrackAudio } from '../../../../mocks/factories/studio';
import * as m from '$paraglide/messages';
import UploadAudioTab from './UploadAudioTab.svelte';

afterEach(cleanup);

function labelIssue(code = 'too_long_after_normalization') {
  return new ApiRequestError({
    error: 'document_invalid',
    message: 'Invalid label',
    status_code: 422,
    detail: { issues: [{ path: 'label', code }] },
  });
}

async function failedFlow(label: string, attach?: AddAudioDeps['attach']) {
  const flow = new AddAudioFlow();
  const deps: AddAudioDeps = {
    upload: vi.fn(async () => ({
      id: 'upload-a',
      filename: 'take.mp3',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      media: makeAudioMediaObject('upload-a'),
    })),
    attach: attach ?? vi.fn(async () => Promise.reject(labelIssue())),
    setCurrent: vi.fn(async () => undefined),
  };
  await flow.submit(
    {
      file: new File(['audio'], 'take.mp3', { type: 'audio/mpeg' }),
      label,
      link: { planVersionId: 'plan-a', lyricsVersionId: 'lyrics-a' },
      linkSnapshot: {
        planVersionId: 'plan-a',
        lyricsVersionId: 'lyrics-a',
        planVersionNumber: 2,
        lyricsVersionNumber: 1,
      },
      makeCurrent: false,
    },
    deps,
  );
  return { flow, deps };
}

describe('UploadAudioTab', () => {
  it('a too-long label disables Add before any request', async () => {
    const flow = new AddAudioFlow();
    const onsubmit = vi.fn(async (_request: AddAudioRequest) => undefined);
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    const view = render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: null,
          planVersionNumber: null,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit,
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });
    await fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: { files: [new File(['audio'], 'take.mp3', { type: 'audio/mpeg' })] },
    });
    await fireEvent.input(screen.getByLabelText(m.studio_audio_label()), {
      target: { value: '\u0344'.repeat(31) },
    });

    expect((await screen.findByRole('alert')).textContent).toContain(m.studio_issue_too_long());
    expect(
      (screen.getByRole('button', { name: m.studio_audio_add() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(onsubmit).not.toHaveBeenCalled();
    client.clear();
  });

  it('a bracket disables Add before any request', async () => {
    const flow = new AddAudioFlow();
    const onsubmit = vi.fn(async (_request: AddAudioRequest) => undefined);
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    const view = render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: null,
          planVersionNumber: null,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit,
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });
    await fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: { files: [new File(['audio'], 'take.mp3', { type: 'audio/mpeg' })] },
    });
    await fireEvent.input(screen.getByLabelText(m.studio_audio_label()), {
      target: { value: 'Take [final]' },
    });

    expect((await screen.findByRole('alert')).textContent).toContain(
      m.studio_issue_reserved_characters(),
    );
    expect(
      (screen.getByRole('button', { name: m.studio_audio_add() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(onsubmit).not.toHaveBeenCalled();
    client.clear();
  });

  it('keeps the plan and lyrics pair captured when the sheet opened', async () => {
    const flow = new AddAudioFlow();
    const onsubmit = vi.fn(async (_request: AddAudioRequest) => undefined);
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    const initialLink = { planVersionId: 'plan-at-open', lyricsVersionId: null };
    const props = {
      flow,
      linkSnapshot: initialLink,
      planVersionNumber: 3,
      lyricsVersionNumber: null,
      defaultMakeCurrent: false,
      onsubmit,
      onretry: vi.fn(async () => undefined),
    };
    const view = render(QueryHarness, {
      props: { component, componentProps: props, client },
    });

    await view.rerender({
      component,
      componentProps: {
        ...props,
        linkSnapshot: { planVersionId: 'plan-after-open', lyricsVersionId: 'lyrics-after-open' },
        planVersionNumber: 4,
        lyricsVersionNumber: 2,
      },
      client,
    });
    const file = new File(['audio'], 'take.mp3', { type: 'audio/mpeg' });
    await fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));

    await waitFor(() => expect(onsubmit).toHaveBeenCalledOnce());
    expect(onsubmit.mock.calls[0][0]).toMatchObject({
      link: { planVersionId: 'plan-at-open', lyricsVersionId: null },
    });
    expect(view.container.querySelector('input[type="file"]')?.getAttribute('accept')).toContain(
      '.flac',
    );
    expect(view.container.querySelector('input[type="file"]')?.getAttribute('accept')).toContain(
      'audio/mpeg',
    );
    client.clear();
  });

  it('a server label issue is shown and the label becomes editable', async () => {
    const { flow } = await failedFlow('Take one');
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    const view = render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: { planVersionId: 'plan-a', lyricsVersionId: null },
          planVersionNumber: 1,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });

    const label = screen.getByLabelText(m.studio_audio_label()) as HTMLInputElement;
    await screen.findByText(m.studio_issue_too_long());
    expect(label.value).toBe('Take one');
    expect(label.disabled).toBe(false);
    expect(label.getAttribute('aria-invalid')).toBe('true');
    expect((view.container.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(
      true,
    );
    expect(view.container.querySelector('input[type="checkbox"]')?.hasAttribute('disabled')).toBe(
      true,
    );
    client.clear();
  });

  it('editing the label hides the stale server issue', async () => {
    const { flow } = await failedFlow('Take one');
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: { planVersionId: 'plan-new', lyricsVersionId: null },
          planVersionNumber: 7,
          lyricsVersionNumber: null,
          defaultMakeCurrent: true,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });

    await fireEvent.input(screen.getByLabelText(m.studio_audio_label()), {
      target: { value: 'Take two' },
    });

    expect(screen.queryByText(m.studio_issue_too_long())).toBeNull();
    expect(screen.queryByText(m.studio_audio_edit_label_to_retry())).toBeNull();
    expect(screen.getByLabelText(m.studio_audio_label()).getAttribute('aria-invalid')).toBeNull();
    client.clear();
  });

  it('Try again is disabled until the rejected label is edited', async () => {
    const { flow } = await failedFlow('Take one');
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: null,
          planVersionNumber: null,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });

    const retry = screen.getByRole('button', { name: m.studio_audio_try_attach_again() });
    expect((retry as HTMLButtonElement).disabled).toBe(true);
    expect(retry.className).toContain('disabled:cursor-not-allowed');
    expect(screen.getByText(m.studio_audio_edit_label_to_retry())).toBeTruthy();
    client.clear();
  });

  it('restoring the rejected text shows the issue again and disables Try again', async () => {
    const { flow } = await failedFlow('Take one');
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: null,
          planVersionNumber: null,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });

    const label = screen.getByLabelText(m.studio_audio_label());
    await fireEvent.input(label, { target: { value: 'Take two' } });
    await fireEvent.input(label, { target: { value: 'Take one' } });

    expect(screen.getByText(m.studio_issue_too_long())).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: m.studio_audio_try_attach_again() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    client.clear();
  });

  it('a retry that fails on the new label shows the new issue', async () => {
    let attempt = 0;
    const attach = vi.fn(async () => {
      attempt++;
      throw labelIssue(attempt === 1 ? 'too_long_after_normalization' : 'reserved_characters');
    });
    const { flow, deps } = await failedFlow('Take one', attach);
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: null,
          planVersionNumber: null,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: async (overrides?: { label: string | null }) => {
            await flow.retryAttach(deps, overrides);
          },
        },
        client,
      },
    });

    const label = screen.getByLabelText(m.studio_audio_label());
    await fireEvent.input(label, { target: { value: 'Take two' } });
    expect(screen.queryByText(m.studio_issue_too_long())).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_try_attach_again() }));

    await waitFor(() => expect(flow.pendingRequest?.label).toBe('Take two'));
    expect(screen.getByText(m.studio_issue_reserved_characters())).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: m.studio_audio_try_attach_again() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    client.clear();
  });

  it('Try again sends the corrected label and keeps the link choice', async () => {
    const flow = new AddAudioFlow();
    const bodyCalls: Array<Record<string, unknown>> = [];
    const upload = vi.fn(async () => ({
      id: 'upload-a',
      filename: 'take.mp3',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      media: makeAudioMediaObject('upload-a'),
    }));
    const attach = vi.fn(async (body) => {
      bodyCalls.push(body);
      if (bodyCalls.length === 1) {
        throw new ApiRequestError({
          error: 'document_invalid',
          message: 'Invalid label',
          status_code: 422,
          detail: { issues: [{ path: 'label', code: 'reserved_characters' }] },
        });
      }
      return makeTrackAudio({ id: 'audio-a' });
    });
    const deps: AddAudioDeps = {
      upload,
      attach,
      setCurrent: vi.fn(async () => undefined),
    };
    const file = new File(['audio'], 'take.mp3', { type: 'audio/mpeg' });
    await flow.submit(
      {
        file,
        label: 'Take [final]',
        link: { planVersionId: 'plan-a', lyricsVersionId: 'lyrics-a' },
        makeCurrent: false,
      },
      deps,
    );
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: { planVersionId: 'plan-a', lyricsVersionId: 'lyrics-a' },
          planVersionNumber: 1,
          lyricsVersionNumber: 1,
          defaultMakeCurrent: false,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: async (overrides?: { label: string | null }) => {
            await flow.retryAttach(deps, overrides);
          },
        },
        client,
      },
    });

    const label = screen.getByLabelText(m.studio_audio_label());
    await fireEvent.input(label, { target: { value: 'Take [final]' } });
    await fireEvent.input(label, { target: { value: 'Corrected take' } });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_try_attach_again() }));

    await waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    expect(upload).toHaveBeenCalledOnce();
    expect(bodyCalls[1]).toEqual({
      ...bodyCalls[0],
      label: 'Corrected take',
    });
    expect(bodyCalls[1]).toMatchObject({
      plan_version_id: 'plan-a',
      lyrics_version_id: 'lyrics-a',
    });
    client.clear();
  });

  it('non-label issues are listed above the retry controls', async () => {
    const flow = new AddAudioFlow();
    flow.phase = 'attach_failed';
    flow.error = new ApiRequestError({
      error: 'document_invalid',
      message: 'Invalid request',
      status_code: 422,
      detail: { issues: [{ path: 'asset', code: 'invalid_asset_ref' }] },
    });
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    render(QueryHarness, {
      props: {
        component,
        componentProps: {
          flow,
          linkSnapshot: null,
          planVersionNumber: null,
          lyricsVersionNumber: null,
          defaultMakeCurrent: false,
          onsubmit: vi.fn(async (_request: AddAudioRequest) => undefined),
          onretry: vi.fn(async () => undefined),
        },
        client,
      },
    });

    expect(await screen.findByText('Validation issue: invalid_asset_ref')).toBeTruthy();
    expect(screen.queryByText(m.studio_issue_too_long())).toBeNull();
    client.clear();
  });
});
