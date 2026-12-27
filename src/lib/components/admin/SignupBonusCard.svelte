<script lang="ts">
  import { onDestroy } from 'svelte';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { AlertCircle, Gift, RotateCw } from '@lucide/svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import {
    adminKeys,
    adminSignupBonusQueryOptions,
    releaseSignupBonusesMutationOptions,
    updateSignupBonusMutationOptions,
  } from '$lib/queries/admin';
  import { isSuperAdmin } from '$lib/stores/auth';
  import { addToast } from '$lib/stores/toasts';
  import type { SignupBonusDraft } from '$lib/components/admin/SignupBonusDraft.svelte';
  import type { PatchSignupBonusRequest, SignupBonusResponse } from '$lib/api/admin';
  import * as m from '$paraglide/messages';

  type SaveSnapshot = {
    tokens: string | null;
    dailyLimit: string | null;
    current: SignupBonusResponse;
    body: PatchSignupBonusRequest;
  };

  let { draft }: { draft: SignupBonusDraft } = $props();

  const queryClient = useQueryClient();
  const bonusQuery = createQuery(() => adminSignupBonusQueryOptions());
  const updateMutation = createMutation(() => updateSignupBonusMutationOptions(queryClient));
  const releaseMutation = createMutation(() => releaseSignupBonusesMutationOptions(queryClient));

  let pendingSave = $state<SaveSnapshot | null>(null);
  let busy = $state<'save' | 'release' | null>(null);
  let saveError = $state('');
  let releaseError = $state('');
  let savedNotice = $state(false);
  let releasedNotice = $state(false);
  let componentSession = 0;
  onDestroy(() => {
    componentSession += 1;
  });

  const tokensText = $derived(draft.tokens ?? String(bonusQuery.data?.tokens ?? ''));
  const dailyLimitText = $derived(draft.dailyLimit ?? String(bonusQuery.data?.daily_limit ?? ''));
  const tokensValue = $derived(parseWholeNumber(tokensText, 0, 10_000));
  const dailyLimitValue = $derived(parseWholeNumber(dailyLimitText, 1, 10_000));
  const changes = $derived(getChanges(bonusQuery.data, tokensValue, dailyLimitValue));

  function parseWholeNumber(value: string, min: number, max: number): number | null {
    if (!/^\d+$/.test(value)) return null;
    const number = Number(value);
    return number >= min && number <= max ? number : null;
  }

  /** What a save would send, or null when a field is invalid or nothing differs from the server. */
  function getChanges(
    current: SignupBonusResponse | undefined,
    tokens: number | null,
    dailyLimit: number | null,
  ): PatchSignupBonusRequest | null {
    if (!current || tokens === null || dailyLimit === null) return null;
    const body: PatchSignupBonusRequest = {};
    if (tokens !== current.tokens) body.tokens = tokens;
    if (dailyLimit !== current.daily_limit) body.daily_limit = dailyLimit;
    return Object.keys(body).length > 0 ? body : null;
  }

  function onDraftInput(field: 'tokens' | 'dailyLimit', value: string, serverValue: number) {
    draft[field] = value === String(serverValue) ? null : value;
    savedNotice = false;
    saveError = '';
  }

  function requestSave() {
    const current = bonusQuery.data;
    if (!$isSuperAdmin || busy || !current || !changes) return;
    pendingSave = {
      tokens: draft.tokens,
      dailyLimit: draft.dailyLimit,
      current,
      body: changes,
    };
    saveError = '';
  }

  function getConfirmationMessage(snapshot: SaveSnapshot): string {
    const newTokens = snapshot.body.tokens;
    const newDailyLimit = snapshot.body.daily_limit;
    if (typeof newTokens === 'number' && typeof newDailyLimit === 'number') {
      return m.admin_signup_bonus_confirm_both({
        oldTokens: snapshot.current.tokens,
        newTokens,
        oldLimit: snapshot.current.daily_limit,
        newLimit: newDailyLimit,
      });
    }
    if (typeof newTokens === 'number') {
      return m.admin_signup_bonus_confirm_tokens({
        old: snapshot.current.tokens,
        new: newTokens,
      });
    }
    return m.admin_signup_bonus_confirm_limit({
      old: snapshot.current.daily_limit,
      new: typeof newDailyLimit === 'number' ? newDailyLimit : snapshot.current.daily_limit,
    });
  }

  async function confirmSave() {
    const snapshot = pendingSave;
    if (!snapshot || busy) return;
    const session = componentSession;
    busy = 'save';
    saveError = '';
    try {
      await updateMutation.mutateAsync(snapshot.body);
      // The draft outlives this card, so what was saved is cleared even when the card is gone.
      if (draft.tokens === snapshot.tokens) draft.tokens = null;
      if (draft.dailyLimit === snapshot.dailyLimit) draft.dailyLimit = null;
      if (session !== componentSession) return;
      pendingSave = null;
      savedNotice = draft.tokens === null && draft.dailyLimit === null;
    } catch {
      if (session !== componentSession) {
        addToast({ type: 'error', message: m.error_generic() });
        return;
      }
      saveError = m.error_generic();
    } finally {
      if (session === componentSession) busy = null;
    }
  }

  function cancelSave() {
    pendingSave = null;
    saveError = '';
  }

  async function releaseHeldBonuses() {
    let held = bonusQuery.data?.held ?? 0;
    if (busy || held === 0) return;
    const session = componentSession;
    busy = 'release';
    releaseError = '';
    releasedNotice = false;
    let released = 0;
    try {
      while (held > 0) {
        const result = await releaseMutation.mutateAsync();
        released += result.released;
        held = result.held;
        if (session !== componentSession) {
          addToast({
            type: 'info',
            message: m.admin_signup_bonus_release_progress({ count: released }),
          });
          return;
        }
        if (result.released === 0) break;
      }
      if (released > 0) {
        releasedNotice = held === 0;
        addToast({
          type: 'success',
          message: m.admin_signup_bonus_released({ count: released }),
        });
      }
      if (held > 0) releaseError = m.admin_signup_bonus_release_stopped();
    } catch {
      if (session !== componentSession) {
        addToast({ type: 'error', message: m.error_generic() });
        return;
      }
      releaseError = m.error_generic();
    } finally {
      // Also after an error or a tab switch: the batches before it did pay.
      void queryClient.invalidateQueries({ queryKey: adminKeys.signupBonus() });
      if (session === componentSession) busy = null;
    }
  }
</script>

<section
  class="mb-5 rounded-xl border border-border bg-surface p-4 md:p-5"
  aria-labelledby="signup-bonus-heading"
>
  <div class="mb-4 flex items-start gap-3">
    <span class="mt-0.5 rounded-lg bg-accent/10 p-2 text-accent"><Gift size={18} /></span>
    <div class="min-w-0 flex-1">
      <h2 id="signup-bonus-heading" class="text-base font-semibold text-text">
        {m.admin_signup_bonus_title()}
      </h2>
      <p class="mt-1 text-sm text-text-muted">{m.admin_signup_bonus_description()}</p>
    </div>
  </div>

  {#if bonusQuery.isPending && !bonusQuery.data}
    <div class="h-16 animate-pulse rounded-lg bg-bg" aria-label={m.common_loading()}></div>
  {:else if bonusQuery.isLoadingError}
    <div
      class="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
      role="alert"
    >
      <AlertCircle size={16} />
      <span>{m.admin_signup_bonus_load_error()}</span>
      <button class="ml-auto underline" onclick={() => bonusQuery.refetch()}
        >{m.common_retry()}</button
      >
    </div>
  {:else if bonusQuery.data}
    {@const current = bonusQuery.data}
    {#if bonusQuery.isError}
      <p
        class="mb-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning"
        role="status"
      >
        {m.admin_signup_bonus_refresh_error()}
        <button class="ml-2 underline" onclick={() => bonusQuery.refetch()}
          >{m.common_retry()}</button
        >
      </p>
    {/if}

    <div class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
      <p class="rounded-lg bg-bg px-3 py-2 text-text-muted">
        {m.admin_signup_bonus_stats_current({ count: current.tokens })}
      </p>
      <p class="rounded-lg bg-bg px-3 py-2 text-text-muted">
        {m.admin_signup_bonus_stats_users({ count: current.granted_total })}
      </p>
      <p class="rounded-lg bg-bg px-3 py-2 text-text-muted">
        {m.admin_signup_bonus_stats_tokens({ count: current.granted_tokens_total })}
      </p>
      <p class="rounded-lg bg-bg px-3 py-2 text-text-muted">
        {m.admin_signup_bonus_stats_daily({
          count: current.granted_last_24h,
          limit: current.daily_limit,
        })}
      </p>
    </div>

    {#if $isSuperAdmin}
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <label class="flex flex-col gap-1.5 text-sm font-medium text-text">
          <span>{m.admin_signup_bonus_tokens_label()}</span>
          <input
            type="number"
            min="0"
            max="10000"
            step="1"
            inputmode="numeric"
            value={tokensText}
            oninput={(event) => onDraftInput('tokens', event.currentTarget.value, current.tokens)}
            aria-label={m.admin_signup_bonus_tokens_label()}
            aria-invalid={tokensValue === null}
            aria-describedby="signup-bonus-tokens-help"
            class="rounded-lg border border-border bg-bg px-3 py-2 text-text focus:border-accent focus:outline-none"
          />
          <span id="signup-bonus-tokens-help" class="text-xs font-normal text-text-muted">
            {tokensValue === null
              ? m.admin_signup_bonus_tokens_invalid()
              : m.admin_signup_bonus_tokens_help()}
          </span>
        </label>
        <label class="flex flex-col gap-1.5 text-sm font-medium text-text">
          <span>{m.admin_signup_bonus_limit_label()}</span>
          <input
            type="number"
            min="1"
            max="10000"
            step="1"
            inputmode="numeric"
            value={dailyLimitText}
            oninput={(event) =>
              onDraftInput('dailyLimit', event.currentTarget.value, current.daily_limit)}
            aria-label={m.admin_signup_bonus_limit_label()}
            aria-invalid={dailyLimitValue === null}
            aria-describedby="signup-bonus-limit-help"
            class="rounded-lg border border-border bg-bg px-3 py-2 text-text focus:border-accent focus:outline-none"
          />
          <span id="signup-bonus-limit-help" class="text-xs font-normal text-text-muted">
            {dailyLimitValue === null
              ? m.admin_signup_bonus_limit_invalid()
              : m.admin_signup_bonus_limit_help()}
          </span>
        </label>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          disabled={busy !== null || !changes}
          onclick={requestSave}
        >
          {busy === 'save' ? m.admin_signup_bonus_saving() : m.common_save()}
        </button>
        {#if savedNotice}<span class="text-sm text-success" role="status"
            >{m.admin_signup_bonus_saved()}</span
          >{/if}
      </div>
    {:else}
      <p class="mt-4 text-sm text-text-muted">{m.admin_signup_bonus_read_only()}</p>
    {/if}

    {#if current.held > 0}
      <div class="mt-4 rounded-lg border border-warning/30 bg-warning/10 p-3">
        <p class="text-sm font-medium text-text">
          {m.admin_signup_bonus_held({ count: current.held })}
        </p>
        <p class="mt-1 text-xs text-text-muted">{m.admin_signup_bonus_raise_limit()}</p>
        {#if $isSuperAdmin}
          <button
            type="button"
            class="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-text disabled:opacity-50"
            disabled={busy !== null}
            onclick={releaseHeldBonuses}
          >
            <RotateCw size={15} />
            {busy === 'release'
              ? m.admin_signup_bonus_releasing()
              : m.admin_signup_bonus_release_button()}
          </button>
        {/if}
      </div>
    {/if}
    {#if releaseError}<p class="mt-3 text-sm text-danger" role="alert">{releaseError}</p>{/if}
    {#if releasedNotice}<p class="mt-3 text-sm text-success" role="status">
        {m.admin_signup_bonus_release_complete()}
      </p>{/if}
  {/if}
</section>

{#if pendingSave}
  <ConfirmDialog
    title={m.admin_signup_bonus_confirm_title()}
    message={getConfirmationMessage(pendingSave)}
    confirmLabel={m.common_save()}
    cancelLabel={m.common_cancel()}
    isPending={busy === 'save'}
    error={saveError}
    onconfirm={confirmSave}
    oncancel={cancelSave}
  />
{/if}
