import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import {
  makeSunoAccount,
  makeSunoGeneration,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { SunoGenerateForm } from '$lib/studio/sunoGenerateForm.svelte';
import { sunoKeys } from '$lib/queries/sunoLink';
import * as m from '$paraglide/messages';
import GenerateSunoTab from './GenerateSunoTab.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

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
      artistVoiceId: 'voice-1',
    },
    generationState: 'ready',
    statusError: null,
    onretrystatus: vi.fn(),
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
  client.setQueryData(sunoKeys.voice('voice-1'), {
    id: 'voice-1',
    name: 'Nightglass',
    image_url: null,
    is_owned: true,
  });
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
        artistVoiceId: 'voice-1',
      },
    });
    expect(screen.getByText(m.suno_generate_instrumental_note())).toBeTruthy();
    expect(screen.queryByRole('group', { name: m.suno_generate_voice_legend() })).toBeNull();
    expect(screen.queryByRole('group', { name: m.suno_generate_singer_legend() })).toBeNull();
    client.clear();
  });

  it('shows voice controls while the artist loads but disables Generate and singer controls', () => {
    const { client } = mount({
      openSnapshot: {
        pair: { planVersionId: 'plan-pending-artist', lyricsVersionId: null },
        planVersionNumber: 5,
        lyricsVersionNumber: null,
        instrumental: false,
        artistVoiceId: undefined,
      },
    });
    expect(screen.getByRole('status').textContent).toBe(m.suno_generate_artist_loading());
    expect(screen.getByRole('group', { name: m.suno_generate_voice_legend() })).toBeTruthy();
    expect(screen.queryByLabelText(m.suno_generate_artist_voice())).toBeNull();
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
        artistVoiceId: undefined,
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

  it('Retry in the error state calls the status retry', async () => {
    const onretrystatus = vi.fn();
    const { client } = mount({
      generationState: 'error',
      statusError: new Error('Connection lookup failed'),
      onretrystatus,
    });
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    expect(onretrystatus).toHaveBeenCalledOnce();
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
        artistVoiceId: undefined,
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
      artistVoiceId: null,
    };
    const { client, props, update } = mount({ openSnapshot });
    props.form.values.voice = { kind: 'none' };
    props.form.values.vocalGender = 'female';
    await update({
      openSnapshot: { ...openSnapshot, artistVoiceId: 'voice-1' },
    });
    expect(props.form.values.voice).toEqual({ kind: 'none' });
    expect(props.form.values.vocalGender).toBe('female');
    expect((screen.getByLabelText(m.suno_generate_no_voice()) as HTMLInputElement).checked).toBe(
      true,
    );
    expect((screen.getByLabelText(m.suno_generate_female()) as HTMLInputElement).checked).toBe(
      true,
    );
    client.clear();
  });

  it('a picked voice sets the singer and choosing a gender switches to No voice', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, ({ request }) => {
        const query = new URL(request.url).searchParams.get('query');
        return HttpResponse.json({
          items: [{ id: 'voice-12', name: 'Voice 12', image_url: null, is_owned: true }].filter(
            (voice) => !query || voice.name.includes(query),
          ),
          next_cursor: null,
        });
      }),
    );
    const { client, props } = mount();
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_voice_choose() }));
    const pickerSearch = await screen.findByRole('searchbox', {
      name: m.suno_voice_picker_search(),
    });
    await fireEvent.input(pickerSearch, { target: { value: 'Voice 12' } });
    await screen.findByRole('button', { name: /Voice 12/ });
    await fireEvent.click(screen.getByRole('button', { name: /Voice 12/ }));
    expect(props.form.values.voice).toEqual({ kind: 'voice', id: 'voice-12', name: 'Voice 12' });
    expect(
      screen
        .getByRole('group', { name: m.suno_generate_singer_legend() })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect((screen.getByLabelText(m.suno_generate_female()) as HTMLInputElement).disabled).toBe(
      false,
    );
    await fireEvent.click(screen.getByLabelText(m.suno_generate_female()));
    expect(props.form.values.voice).toEqual({ kind: 'none' });
    expect(screen.getByText(m.suno_generate_switched_voice())).toBeTruthy();
    expect((screen.getByLabelText(m.suno_generate_no_voice()) as HTMLInputElement).checked).toBe(
      true,
    );
    client.clear();
  });

  it('with a plan without voices, checks No voice and sends null instead of the artist voice', async () => {
    const submitGeneration = vi.fn().mockResolvedValue({
      status: 202,
      generation: makeSunoGeneration(),
    });
    const { client } = mount({
      submitGeneration,
      account: {
        data: makeSunoAccount({
          can: { generate_custom: true, advanced_controls: true, voices: false, download: true },
        }),
        error: null,
        isPending: false,
        isRefetchError: false,
        refetch: vi.fn(),
      },
    });
    expect((screen.getByLabelText(m.suno_generate_no_voice()) as HTMLInputElement).checked).toBe(
      true,
    );
    expect(
      (
        screen.getByLabelText(
          m.suno_generate_voice_artist_named({ name: 'Nightglass' }),
        ) as HTMLInputElement
      ).disabled,
    ).toBe(true);
    expect(screen.queryByRole('button', { name: m.suno_generate_voice_choose() })).toBeNull();
    expect(screen.getByText(m.suno_generate_voice_no_plan())).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_submit() }));
    await waitFor(() => expect(submitGeneration).toHaveBeenCalledOnce());
    expect(submitGeneration.mock.calls[0]?.[0].body.voice_id).toBeNull();
    client.clear();
  });
});
