<script lang="ts">
  import type { components } from '$lib/api/types';
  import SunoConnectPrompt from '$lib/components/studio/suno/SunoConnectPrompt.svelte';
  import { isAppDirty } from '$lib/services/appDirty';
  import type { SunoState } from '$lib/queries/sunoLink';
  import * as m from '$paraglide/messages';

  type TrackAudio = components['schemas']['TrackAudioOut'];
  type ConnectionState = Extract<SunoState, 'active' | 'not_connected' | 'reauth'>;

  let {
    audios,
    connection,
    returnTo,
    busy,
    importingAudioId,
    refreshError,
    onuse,
    onretry,
  }: {
    audios: TrackAudio[];
    connection: ConnectionState;
    returnTo: string;
    busy: boolean;
    importingAudioId: string | null;
    refreshError: boolean;
    onuse: (audio: TrackAudio) => void;
    onretry: () => void;
  } = $props();
</script>

{#if connection === 'not_connected' || connection === 'reauth'}
  <SunoConnectPrompt connectionState={connection} {returnTo} connectBlocked={() => isAppDirty()} />
{:else}
  <div class="space-y-4">
    <p class="text-sm text-text-muted">{m.studio_suno_cover_explain()}</p>
    {#if refreshError}
      <div
        role="status"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
      >
        <span class="text-sm text-text-muted">{m.library_load_error()}</span>
        <button
          class="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold"
          type="button"
          onclick={onretry}>{m.studio_retry()}</button
        >
      </div>
    {/if}
    <ul class="space-y-2">
      {#each audios as audio (audio.id)}
        {@const pending = importingAudioId === audio.id}
        <li class="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-semibold"
                >{m.studio_audio_version_short({
                  number: String(audio.version_number),
                })}</span
              >
              {#if audio.is_current}<span
                  class="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold text-accent"
                  >{m.studio_audio_current()}</span
                >{/if}
            </div>
            {#if audio.label}<p class="truncate text-sm">{audio.label}</p>{/if}
            <p class="text-xs text-text-muted">{m.studio_audio_origin_suno()}</p>
          </div>
          <button
            class="min-h-11 shrink-0 rounded-lg bg-accent px-3 text-sm font-semibold text-bg aria-disabled:opacity-50"
            type="button"
            aria-label={m.studio_suno_cover_use_aria({ number: String(audio.version_number) })}
            aria-busy={pending ? 'true' : undefined}
            aria-disabled={busy ? 'true' : undefined}
            onclick={() => {
              if (!busy) onuse(audio);
            }}
            >{#if pending}<span role="status">{m.studio_suno_cover_importing()}</span
              >{:else}{m.studio_suno_cover_use()}{/if}</button
          >
        </li>
      {/each}
    </ul>
  </div>
{/if}
