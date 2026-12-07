import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { delay, http, HttpResponse } from 'msw';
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
import * as sunoGenerateForm from '$lib/studio/sunoGenerateForm.svelte';
import { EMPTY_SUNO_OPTIONS } from '$lib/studio/sunoOptions';
import type { GenerateOpenSnapshot } from '$lib/studio/sunoGenerateForm.svelte';
import { sunoKeys } from '$lib/queries/sunoLink';
import * as m from '$paraglide/messages';
import GenerateSunoTab from './GenerateSunoTab.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

function mount(overrides: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { openSnapshot: openSnapshotOverride, ...otherOverrides } = overrides;
  const defaultOpenSnapshot: GenerateOpenSnapshot = {
    pair: { planVersionId: 'plan-at-open', lyricsVersionId: 'lyrics-at-open' },
    planVersionNumber: 3,
    lyricsVersionNumber: 2,
    instrumental: false,
    planOptions: EMPTY_SUNO_OPTIONS,
    artistVoiceId: 'voice-1',
  };
  const props = {
    projectId: 'project-1',
    trackId: 'track-1',
    track: makeTrackDetail({ id: 'track-1', title: 'Song' }),
    userId: 'user-1',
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
    openSnapshot: defaultOpenSnapshot,
  };
  Object.assign(props, otherOverrides);
  props.openSnapshot = {
    ...defaultOpenSnapshot,
    ...(openSnapshotOverride as Partial<GenerateOpenSnapshot> | undefined),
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
  it('prefills plan options once and keeps user edits across a new plan version', async () => {
    const planOptions = {
      model: 'V5',
      vocalGender: 'female' as const,
      controls: { weirdness: 0.63, styleInfluence: 0.86, variety: 1 },
    };
    const form = new SunoGenerateForm();
    const first = mount({
      form,
      openSnapshot: {
        pair: { planVersionId: 'plan-prefill-1', lyricsVersionId: null },
        planVersionNumber: 10,
        lyricsVersionNumber: null,
        instrumental: false,
        planOptions,
        artistVoiceId: 'voice-1',
      },
    });

    await waitFor(() => expect(form.values.controls.weirdness).toBe(0.63));
    expect(form.values.model).toBe('V5');
    expect(form.values.vocalGender).toBe('female');
    const weirdness = screen.getByRole('slider', { name: m.suno_options_weirdness() });
    expect(weirdness.getAttribute('aria-valuetext')).toBe('63%');
    await fireEvent.input(weirdness, { target: { value: '40' } });
    expect(form.values.controls.weirdness).toBe(0.4);

    await first.update({
      openSnapshot: {
        pair: { planVersionId: 'plan-prefill-2', lyricsVersionId: null },
        planVersionNumber: 11,
        lyricsVersionNumber: null,
        instrumental: false,
        planOptions: { ...planOptions, controls: { ...planOptions.controls, variety: 2 } },
        artistVoiceId: 'voice-1',
      },
    });
    expect(screen.getByText(/Plan v11's Suno options are available/)).toBeTruthy();
    expect(form.values.controls.weirdness).toBe(0.4);
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_prefill_use() }));
    expect(form.values.controls).toEqual({ weirdness: 0.63, styleInfluence: 0.86, variety: 2 });
    expect(form.prefilledFor).toBe('plan-prefill-2');
    first.client.clear();
  });

  it('keeps the pending prefill tied to the open plan across mounts', async () => {
    const form = new SunoGenerateForm();
    const plan = (id: string, version: number, weirdness: number) => ({
      pair: { planVersionId: id, lyricsVersionId: null },
      planVersionNumber: version,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: {
        model: null,
        vocalGender: null,
        controls: { weirdness, styleInfluence: null, variety: null },
      },
      artistVoiceId: 'voice-1',
    });

    const first = mount({ form, openSnapshot: plan('plan-a', 1, 0.2) });
    await waitFor(() => expect(form.values.controls.weirdness).toBe(0.2));
    await fireEvent.input(screen.getByRole('slider', { name: m.suno_options_weirdness() }), {
      target: { value: '90' },
    });
    expect(form.values.controls.weirdness).toBe(0.9);
    expect(form.edited).toBe(true);
    first.unmount();
    first.client.clear();

    const second = mount({ form, openSnapshot: plan('plan-b', 2, 0.7) });
    await waitFor(() =>
      expect(form.pendingPrefill).toEqual({ planVersionId: 'plan-b', versionNumber: 2 }),
    );
    expect(screen.getByText(/Plan v2's Suno options are available/)).toBeTruthy();
    second.unmount();
    second.client.clear();

    const third = mount({ form, openSnapshot: plan('plan-a', 1, 0.2) });
    await waitFor(() => expect(form.pendingPrefill).toBeNull());
    expect(screen.queryByText(/Plan v2's Suno options are available/)).toBeNull();
    expect(form.values.controls.weirdness).toBe(0.9);
    expect(
      screen
        .getByRole('slider', { name: m.suno_options_weirdness() })
        .getAttribute('aria-valuetext'),
    ).toBe('90%');
    third.client.clear();
  });

  it('shows gated plan values, keeps the singer greyed, and omits gated fields', async () => {
    const submitGeneration = vi.fn().mockResolvedValue({
      status: 202,
      generation: makeSunoGeneration(),
    });
    const form = new SunoGenerateForm();
    const { client } = mount({
      form,
      submitGeneration,
      openSnapshot: {
        pair: { planVersionId: 'gated-plan', lyricsVersionId: null },
        planVersionNumber: 3,
        lyricsVersionNumber: null,
        instrumental: false,
        planOptions: {
          model: null,
          vocalGender: 'female',
          controls: { weirdness: 0.63, styleInfluence: 0.86, variety: 1 },
        },
        artistVoiceId: null,
      },
      account: {
        data: makeSunoAccount({
          can: { generate_custom: true, advanced_controls: false, voices: true, download: true },
        }),
        error: null,
        isPending: false,
        isRefetchError: false,
        refetch: vi.fn(),
      },
    });
    expect(screen.getByRole('slider', { name: m.suno_options_weirdness() })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByText(m.suno_option_not_on_plan())).toBeTruthy();
    const singerGroup = screen.getByRole('group', { name: m.suno_generate_singer_legend() });
    const female = screen.getByLabelText(m.suno_generate_female()) as HTMLInputElement;
    await waitFor(() => expect(female.checked).toBe(true));
    expect(female.disabled).toBe(true);
    const describedBy = singerGroup.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(describedBy).toContain('suno-generation-controls-not-on-plan');
    expect(document.getElementById('suno-generation-controls-not-on-plan')?.textContent).toContain(
      m.suno_option_not_on_plan(),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_submit() }));
    await waitFor(() => expect(submitGeneration).toHaveBeenCalledOnce());
    expect(submitGeneration.mock.calls[0]?.[0].body.controls).toEqual({ variety: 1 });
    expect(submitGeneration.mock.calls[0]?.[0].body).not.toHaveProperty('vocal_gender');
    client.clear();
  });

  it('does not rerun plan prefill when the user edits a slider', async () => {
    const prefill = vi.spyOn(sunoGenerateForm, 'applyPlanPrefill');
    const { client } = mount();
    await waitFor(() => expect(prefill).toHaveBeenCalledOnce());
    await fireEvent.input(screen.getByRole('slider', { name: m.suno_options_weirdness() }), {
      target: { value: '40' },
    });
    expect(prefill).toHaveBeenCalledOnce();
    client.clear();
  });

  it('updates the variety selector when plan prefill arrives after the controls mount', async () => {
    const { client, update } = mount({
      account: {
        data: null,
        error: null,
        isPending: true,
        isRefetchError: false,
        refetch: vi.fn(),
      },
    });
    expect((screen.getByLabelText(m.suno_options_variety()) as HTMLSelectElement).value).toBe('');
    await update({
      account: {
        data: makeSunoAccount({
          can: { generate_custom: true, advanced_controls: true, voices: true, download: true },
        }),
        error: null,
        isPending: false,
        isRefetchError: false,
        refetch: vi.fn(),
      },
      openSnapshot: {
        pair: { planVersionId: 'late-variety-plan', lyricsVersionId: null },
        planVersionNumber: 13,
        lyricsVersionNumber: null,
        instrumental: false,
        planOptions: {
          model: null,
          vocalGender: null,
          controls: { weirdness: null, styleInfluence: null, variety: 1 },
        },
        artistVoiceId: null,
      },
    });
    expect(
      (await screen.findByLabelText(m.suno_options_variety())) as HTMLSelectElement,
    ).toHaveProperty('value', '1');
    client.clear();
  });

  it('keeps plan controls for instrumental generation and never prefills its singer', async () => {
    const submitGeneration = vi.fn().mockResolvedValue({
      status: 202,
      generation: makeSunoGeneration(),
    });
    const form = new SunoGenerateForm();
    const { client } = mount({
      form,
      submitGeneration,
      openSnapshot: {
        pair: { planVersionId: 'instrumental-controls', lyricsVersionId: null },
        planVersionNumber: 12,
        lyricsVersionNumber: null,
        instrumental: true,
        planOptions: {
          model: null,
          vocalGender: 'female',
          controls: { weirdness: 0.2, styleInfluence: 0.3, variety: 4 },
        },
        artistVoiceId: 'voice-1',
      },
    });
    await waitFor(() => expect(form.values.controls.variety).toBe(4));
    expect(form.values.vocalGender).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_submit() }));
    await waitFor(() => expect(submitGeneration).toHaveBeenCalledOnce());
    expect(submitGeneration.mock.calls[0]?.[0].body.controls).toEqual({
      weirdness: 0.2,
      style_influence: 0.3,
      variety: 4,
    });
    client.clear();
  });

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
    expect(screen.getByText(m.suno_generate_artist_loading())).toBeTruthy();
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

  it('No voice and back to the picked voice without reopening the picker', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, () =>
        HttpResponse.json({
          items: [{ id: 'voice-12', name: 'Voice 12', image_url: null, is_owned: true }],
          next_cursor: null,
        }),
      ),
    );
    const { client, props } = mount();
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_voice_choose() }));
    await fireEvent.click(await screen.findByRole('button', { name: /Voice 12/ }));
    const pickedVoice = m.suno_generate_voice_picked({ name: 'Voice 12' });
    expect((screen.getByLabelText(pickedVoice) as HTMLInputElement).checked).toBe(true);

    await fireEvent.click(screen.getByLabelText(m.suno_generate_no_voice()));
    expect((screen.getByLabelText(pickedVoice) as HTMLInputElement).checked).toBe(false);
    expect(props.form.values.voice).toEqual({ kind: 'none' });

    await fireEvent.click(screen.getByLabelText(pickedVoice));
    expect((screen.getByLabelText(pickedVoice) as HTMLInputElement).checked).toBe(true);
    expect(props.form.values.voice).toEqual({ kind: 'voice', id: 'voice-12', name: 'Voice 12' });
    client.clear();
  });

  it('Escape and Cancel return focus to Choose another voice', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, () =>
        HttpResponse.json({ items: [], next_cursor: null }),
      ),
    );
    const { client } = mount();
    const choose = screen.getByRole('button', { name: m.suno_generate_voice_choose() });
    await fireEvent.click(choose);
    const search = await screen.findByRole('searchbox', { name: m.suno_voice_picker_search() });
    search.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await waitFor(() => expect(document.activeElement).toBe(choose));
    expect(screen.queryByRole('region', { name: m.suno_voice_picker_title() })).toBeNull();

    await fireEvent.click(choose);
    await screen.findByRole('searchbox', { name: m.suno_voice_picker_search() });
    await fireEvent.click(screen.getByRole('button', { name: m.common_cancel() }));
    await waitFor(() => expect(document.activeElement).toBe(choose));
    client.clear();
  });

  it('a picked voice survives closing and reopening the sheet', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, () =>
        HttpResponse.json({
          items: [{ id: 'voice-12', name: 'Voice 12', image_url: null, is_owned: true }],
          next_cursor: null,
        }),
      ),
    );
    const form = new SunoGenerateForm();
    const first = mount({ form });
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generate_voice_choose() }));
    await fireEvent.click(await screen.findByRole('button', { name: /Voice 12/ }));
    first.unmount();

    const reopened = mount({ form });
    const picked = screen.getByLabelText(
      m.suno_generate_voice_picked({ name: 'Voice 12' }),
    ) as HTMLInputElement;
    expect(picked.checked).toBe(true);
    expect(form.values.voice).toEqual({ kind: 'voice', id: 'voice-12', name: 'Voice 12' });
    first.client.clear();
    reopened.client.clear();
  });

  it.each(['loading', 'resolved', 'missing', 'failed'] as const)(
    'the artist label while the lookup loads, resolves, is missing or fails: %s',
    async (lookupState) => {
      let requests = 0;
      server.use(
        http.get(`${BASE}/v1/integrations/suno/voices`, async ({ request }) => {
          requests += 1;
          const collection = new URL(request.url).searchParams.get('collection');
          if (lookupState === 'loading') await delay(100);
          if (lookupState === 'failed') {
            return HttpResponse.json(
              { error: 'suno_unavailable', message: 'Unavailable', status_code: 500 },
              { status: 500 },
            );
          }
          const items =
            lookupState === 'resolved' && collection === 'own'
              ? [{ id: 'lookup-voice', name: 'Found voice', image_url: null, is_owned: true }]
              : [];
          return HttpResponse.json({ items, next_cursor: null });
        }),
      );
      const { client } = mount({
        openSnapshot: {
          pair: { planVersionId: 'lookup-plan', lyricsVersionId: null },
          planVersionNumber: 8,
          lyricsVersionNumber: null,
          instrumental: false,
          artistVoiceId: 'lookup-voice',
        },
      });
      const generate = screen.getByRole('button', { name: m.suno_generate_submit() });
      expect((generate as HTMLButtonElement).disabled).toBe(false);
      if (lookupState === 'loading') {
        await waitFor(() => expect(requests).toBeGreaterThan(0));
        expect(screen.getByLabelText(m.suno_generate_artist_voice())).toBeTruthy();
      } else if (lookupState === 'resolved') {
        await screen.findByLabelText(m.suno_generate_voice_artist_named({ name: 'Found voice' }));
      } else if (lookupState === 'missing') {
        await screen.findByText(m.suno_generate_voice_artist_missing());
        expect(screen.getByLabelText(m.suno_generate_artist_voice())).toBeTruthy();
      } else {
        await waitFor(() => expect(requests).toBeGreaterThanOrEqual(2));
        expect(screen.getByLabelText(m.suno_generate_artist_voice())).toBeTruthy();
      }
      expect((generate as HTMLButtonElement).disabled).toBe(false);
      client.clear();
    },
  );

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
