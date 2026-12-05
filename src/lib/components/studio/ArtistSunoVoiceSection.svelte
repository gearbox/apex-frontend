<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { tick } from 'svelte';
  import type { components } from '$lib/api/types';
  import { artistSaveError } from '$lib/studio/formErrors';
  import { updateArtistMutationOptions } from '$lib/queries/studio';
  import { sunoConnectionQueryOptions, sunoState } from '$lib/queries/sunoLink';
  import {
    sunoAccountQueryOptions,
    sunoGenerationAccountEnabled,
    retrySunoStatus,
    sunoStatusError,
  } from '$lib/queries/sunoGeneration';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import {
    sunoVoicesState,
    sunoVoiceQueryOptions,
    type SunoVoicesState,
  } from '$lib/queries/sunoVoices';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { studioIntegrations } from '$lib/studio/paths';
  import { addToast } from '$lib/stores/toasts';
  import SunoVoicePicker from '$lib/components/studio/audio/SunoVoicePicker.svelte';
  import * as m from '$paraglide/messages';

  type Artist = components['schemas']['ArtistOut'];

  let { artist }: { artist: Artist } = $props();
  const qc = useQueryClient();
  const sessionTracker = componentSession();
  const connection = createQuery(() => sunoConnectionQueryOptions());
  const linkState = $derived(sunoState(connection));
  const account = createQuery(() =>
    sunoAccountQueryOptions(sunoGenerationAccountEnabled(linkState)),
  );
  const voicesState: SunoVoicesState = $derived(
    sunoVoicesState(linkState, connection.data, account),
  );
  const voice = createQuery(() =>
    sunoVoiceQueryOptions(qc, artist.suno_voice_id, voicesState === 'ready'),
  );
  const updateMutation = createMutation(() => updateArtistMutationOptions(qc, artist.id));
  let pickerOpen = $state(false);
  let message = $state('');
  let pickerButton: HTMLButtonElement | undefined = $state();

  async function closePickerAndFocus(): Promise<void> {
    pickerOpen = false;
    await tick();
    pickerButton?.focus();
  }

  async function saveVoice(id: string | null): Promise<void> {
    if (updateMutation.isPending) return;
    message = '';
    const session = sessionTracker.capture();
    const patch: components['schemas']['ArtistPatch'] = { suno_voice_id: id };
    try {
      await updateMutation.mutateAsync(patch);
      if (!session.active) {
        addToast({
          type: 'success',
          message: id === null ? m.artist_suno_voice_removed() : m.artist_suno_voice_saved(),
        });
        return;
      }
      pickerOpen = false;
      await tick();
      pickerButton?.focus();
      addToast({
        type: 'success',
        message: id === null ? m.artist_suno_voice_removed() : m.artist_suno_voice_saved(),
      });
    } catch (error) {
      const errorMessage = artistSaveError(error);
      if (!session.active) {
        if (errorMessage) addToast({ type: 'error', message: errorMessage });
        return;
      }
      message = errorMessage;
    }
  }

  function selectVoice(selected: import('$lib/queries/sunoVoices').SunoVoice): void {
    if (!sessionTracker.capture().active) return;
    if (selected.id === artist.suno_voice_id) {
      void closePickerAndFocus();
      return;
    }
    void saveVoice(selected.id);
  }
</script>

{#if voicesState !== 'off'}
  <section
    class="space-y-4 rounded-2xl border border-border bg-surface p-5 md:p-7"
    aria-labelledby="artist-suno-voice-heading"
  >
    <header class="space-y-1">
      <h2 id="artist-suno-voice-heading" class="font-display text-xl font-semibold text-text">
        {m.artist_suno_voice_heading()}
      </h2>
      <p class="text-sm text-text-muted">{m.artist_suno_voice_hint()}</p>
    </header>

    {#if voicesState === 'loading'}
      <div
        role="status"
        aria-label={m.common_loading()}
        class="h-10 animate-pulse rounded-lg bg-surface-hover"
      ></div>
    {:else if voicesState === 'not_connected' || voicesState === 'reauth'}
      <div class="space-y-3">
        <p class="text-sm text-text-muted">
          {voicesState === 'reauth' ? m.suno_status_reauth() : m.artist_suno_voice_connect_hint()}
        </p>
        <a href={studioIntegrations()} class="text-sm font-semibold text-accent underline">
          {m.artist_suno_voice_connected_services()}
        </a>
      </div>
    {:else if voicesState === 'not_on_plan'}
      <p class="text-sm text-text-muted">{m.suno_generate_voice_no_plan()}</p>
    {:else if voicesState === 'error'}
      <p role="alert" class="text-sm text-danger">
        {sunoErrorMessage(sunoStatusError(connection, account)) || m.artist_suno_voice_error()}
      </p>
      <button
        type="button"
        class="text-sm underline"
        onclick={() => void retrySunoStatus(connection, account)}
      >
        {m.common_retry()}
      </button>
    {:else if voicesState === 'ready'}
      <div class="flex flex-wrap items-center gap-3">
        {#if artist.suno_voice_id}
          {#if voice.data?.image_url}
            <img
              src={voice.data.image_url}
              alt=""
              referrerpolicy="no-referrer"
              loading="lazy"
              class="h-12 w-12 rounded object-cover"
            />
          {:else}
            <span
              class="grid h-12 w-12 place-items-center rounded bg-surface-hover"
              aria-hidden="true">♫</span
            >
          {/if}
          <p class="min-w-0 flex-1 truncate text-sm font-medium">
            {#if voice.data?.name}
              {voice.data.name}
            {:else if voice.data === null}
              {m.artist_suno_voice_missing()}
            {:else}
              {m.artist_suno_voice_set()}
            {/if}
          </p>
        {:else}
          <p class="flex-1 text-sm text-text-muted">{m.artist_suno_voice_none()}</p>
        {/if}
        <button
          bind:this={pickerButton}
          type="button"
          class="rounded-lg border border-border px-3 py-2 text-sm font-semibold"
          aria-expanded={pickerOpen}
          aria-controls="suno-voice-picker"
          disabled={updateMutation.isPending}
          onclick={() => (pickerOpen = true)}
        >
          {updateMutation.isPending
            ? m.studio_saving()
            : artist.suno_voice_id
              ? m.artist_suno_voice_change()
              : m.artist_suno_voice_choose()}
        </button>
        {#if artist.suno_voice_id}
          <button
            type="button"
            class="rounded-lg px-3 py-2 text-sm text-text-muted underline"
            disabled={updateMutation.isPending}
            onclick={() => void saveVoice(null)}
          >
            {updateMutation.isPending ? m.studio_saving() : m.artist_suno_voice_remove()}
          </button>
        {/if}
      </div>
      {#if pickerOpen}
        <SunoVoicePicker
          selectedId={artist.suno_voice_id}
          artistVoiceId={artist.suno_voice_id}
          headingLevel={3}
          onselect={selectVoice}
          oncancel={() => void closePickerAndFocus()}
        />
      {/if}
    {/if}

    {#if artist.suno_voice_id && voicesState !== 'ready'}
      <button
        type="button"
        class="rounded-lg px-3 py-2 text-sm text-text-muted underline disabled:opacity-50"
        disabled={updateMutation.isPending}
        onclick={() => void saveVoice(null)}
      >
        {updateMutation.isPending ? m.studio_saving() : m.artist_suno_voice_remove()}
      </button>
    {/if}
    {#if message}
      <p role="alert" class="text-sm text-danger">{message}</p>
    {/if}
  </section>
{/if}
