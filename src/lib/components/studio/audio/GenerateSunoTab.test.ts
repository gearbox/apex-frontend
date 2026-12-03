import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import {
  makeSunoAccount,
  makeSunoGeneration,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { SunoGenerateForm } from '$lib/studio/sunoGenerateForm.svelte';
import * as m from '$paraglide/messages';
import GenerateSunoTab from './GenerateSunoTab.svelte';

afterEach(cleanup);

function mount(overrides: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = {
    projectId: 'project-1',
    trackId: 'track-1',
    track: makeTrackDetail({ id: 'track-1', title: 'Song' }),
    userId: 'user-1',
    openSnapshot: {
      pair: { planVersionId: 'plan-at-open', lyricsVersionId: 'lyrics-at-open' },
      planVersionNumber: 3,
      lyricsVersionNumber: 2,
      instrumental: false,
      artistHasVoice: true,
    },
    generationState: 'ready',
    connection: 'active',
    account: {
      data: makeSunoAccount({
        can: { generate_custom: true, advanced_controls: true, voices: true, download: true },
      }),
      error: null,
      isPending: false,
      isRefetchError: false,
      refetch: vi.fn(),
    },
    form: new SunoGenerateForm(),
    submitGeneration: vi.fn().mockResolvedValue({ status: 202, generation: makeSunoGeneration() }),
    onclose: vi.fn(),
    onexport: vi.fn(),
    onscoperequired: vi.fn(),
    ...overrides,
  };
  const view = render(QueryHarness, {
    props: {
      component: GenerateSunoTab as Component<object>,
      componentProps: props,
      client,
    },
  });
  return {
    ...view,
    client,
    props,
    update: (nextProps: Record<string, unknown>) =>
      view.rerender({
        component: GenerateSunoTab as Component<object>,
        componentProps: { ...props, ...nextProps },
        client,
      }),
  };
}

describe('GenerateSunoTab', () => {
  it('submits the pair captured at sheet open and reuses the key and body after a retryable error', async () => {
    const submitGeneration = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Network error'))
      .mockResolvedValueOnce({ status: 202, generation: makeSunoGeneration() });
    const { client } = mount({ submitGeneration });

    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_submit() }));
    await screen.findByRole('button', { name: m.suno_generate_try_again() });

    const first = submitGeneration.mock.calls[0]?.[0];
    expect(first.body).toMatchObject({
      plan_version_id: 'plan-at-open',
      lyrics_version_id: 'lyrics-at-open',
    });
    expect(first.body).not.toHaveProperty('voice_id');
    expect(first.body).not.toHaveProperty('vocal_gender');

    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_try_again() }));
    await waitFor(() => expect(submitGeneration).toHaveBeenCalledTimes(2));
    expect(submitGeneration.mock.calls[1]?.[0]).toEqual(first);
    client.clear();
  });

  it('omits voice and singer controls for an instrumental snapshot', () => {
    const { client } = mount({
      openSnapshot: {
        pair: { planVersionId: 'instrumental-plan', lyricsVersionId: null },
        planVersionNumber: 4,
        lyricsVersionNumber: null,
        instrumental: true,
        artistHasVoice: true,
      },
    });
    expect(screen.getByText(m.suno_generate_instrumental_note())).toBeTruthy();
    expect(screen.queryByRole('group', { name: m.suno_generate_voice_legend() })).toBeNull();
    expect(screen.queryByRole('group', { name: m.suno_generate_singer_legend() })).toBeNull();
    client.clear();
  });

  it('unknown artist voice disables Generate and hides singer controls', () => {
    const { client } = mount({
      openSnapshot: {
        pair: { planVersionId: 'plan-pending-artist', lyricsVersionId: null },
        planVersionNumber: 5,
        lyricsVersionNumber: null,
        instrumental: false,
        artistHasVoice: null,
      },
    });
    expect(screen.getByRole('status').textContent).toBe(m.suno_generate_artist_loading());
    expect(screen.queryByRole('group', { name: m.suno_generate_voice_legend() })).toBeNull();
    expect(screen.queryByRole('group', { name: m.suno_generate_singer_legend() })).toBeNull();
    expect(
      (screen.getByRole('button', { name: m.suno_generate_submit() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    client.clear();
  });

  it('artist load errors keep generation blocked and offer Retry', async () => {
    const retryArtist = vi.fn();
    const { client } = mount({
      artistError: true,
      retryArtist,
      openSnapshot: {
        pair: { planVersionId: 'plan-pending-artist', lyricsVersionId: null },
        planVersionNumber: 5,
        lyricsVersionNumber: null,
        instrumental: false,
        artistHasVoice: null,
      },
    });
    expect(screen.getByRole('alert').textContent).toBe(m.suno_generate_artist_error());
    expect(
      (screen.getByRole('button', { name: m.suno_generate_submit() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    expect(retryArtist).toHaveBeenCalledOnce();
    client.clear();
  });

  it('an instrumental plan can generate while the artist loads', async () => {
    const submitGeneration = vi
      .fn()
      .mockResolvedValue({ status: 202, generation: makeSunoGeneration() });
    const { client } = mount({
      openSnapshot: {
        pair: { planVersionId: 'instrumental-pending-artist', lyricsVersionId: null },
        planVersionNumber: 6,
        lyricsVersionNumber: null,
        instrumental: true,
        artistHasVoice: null,
      },
      submitGeneration,
    });
    const submit = screen.getByRole('button', { name: m.suno_generate_submit() });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(submit);
    await waitFor(() => expect(submitGeneration).toHaveBeenCalledOnce());
    expect(submitGeneration.mock.calls[0]?.[0].body).not.toHaveProperty('voice_id');
    expect(submitGeneration.mock.calls[0]?.[0].body).not.toHaveProperty('vocal_gender');
    client.clear();
  });

  it('the artist voice resolved after open does not reset the chosen values', async () => {
    const openSnapshot = {
      pair: { planVersionId: 'plan-a', lyricsVersionId: null },
      planVersionNumber: 7,
      lyricsVersionNumber: null,
      instrumental: false,
      artistHasVoice: false,
    };
    const { client, props, update } = mount({ openSnapshot });
    props.form.values.voice = 'none';
    props.form.values.vocalGender = 'female';
    await update({
      openSnapshot: { ...openSnapshot, artistHasVoice: true },
    });
    expect(props.form.values.voice).toBe('none');
    expect(props.form.values.vocalGender).toBe('female');
    expect((screen.getByLabelText(m.suno_generate_no_voice()) as HTMLInputElement).checked).toBe(
      true,
    );
    expect((screen.getByLabelText(m.suno_generate_female()) as HTMLInputElement).checked).toBe(
      true,
    );
    client.clear();
  });
});
