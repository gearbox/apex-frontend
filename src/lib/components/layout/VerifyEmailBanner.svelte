<script lang="ts">
  import { onMount } from 'svelte';
  import { createMutation, createQuery } from '@tanstack/svelte-query';
  import { X } from '@lucide/svelte';
  import { currentUser, getCurrentUser, setUser } from '$lib/stores/auth';
  import { addToast } from '$lib/stores/toasts';
  import { isRequestCancellation } from '$lib/api/client';
  import { ApiRequestError } from '$lib/api/errors';
  import { resendVerificationMutationOptions } from '$lib/queries/user';
  import { publicSignupBonusQueryOptions } from '$lib/queries/billing';
  import { startProfileVerificationFocusRefresh } from '$lib/services/profileVerificationFocus';
  import * as m from '$paraglide/messages';

  let { userId }: { userId: string } = $props();
  const bonusQuery = createQuery(() => publicSignupBonusQueryOptions());
  const resendMutation = createMutation(() => resendVerificationMutationOptions());
  function getDismissalKey(): string {
    return `apex:signup-bonus-dismissed:${userId}`;
  }
  let dismissalReady = $state(false);
  let dismissed = $state(false);
  let notice = $state('');
  let error = $state('');

  onMount(() => {
    try {
      dismissed = sessionStorage.getItem(getDismissalKey()) === 'true';
    } catch {
      dismissed = false;
    }
    dismissalReady = true;
    return startProfileVerificationFocusRefresh();
  });

  function dismiss() {
    dismissed = true;
    try {
      sessionStorage.setItem(getDismissalKey(), 'true');
    } catch {
      // The in-memory dismissal still lasts while this app shell is mounted.
    }
  }

  async function resendEmail() {
    const requestedUser = getCurrentUser();
    if (!requestedUser || requestedUser.id !== userId || resendMutation.isPending) return;
    notice = '';
    error = '';
    try {
      const result = await resendMutation.mutateAsync();
      const current = getCurrentUser();
      if (current?.id !== userId) return;
      if (result.kind === 'already_verified') {
        setUser({ ...current, email_verified: true });
        return;
      }
      notice = m.profile_verification_sent({ email: requestedUser.email });
    } catch (cause) {
      if (isRequestCancellation(cause)) return;
      if (getCurrentUser()?.id !== userId) {
        addToast({ type: 'error', message: m.error_generic() });
        return;
      }
      error =
        cause instanceof ApiRequestError && cause.status_code === 429
          ? m.error_rate_limited()
          : m.error_generic();
    }
  }
</script>

{#if dismissalReady && !dismissed && $currentUser?.id === userId && !$currentUser.email_verified && bonusQuery.data?.tokens}
  <aside
    role="status"
    aria-live="polite"
    class="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-[89] border-t border-accent/30 bg-surface px-4 py-3 shadow-lg [padding-left:max(1rem,env(safe-area-inset-left))] [padding-right:max(1rem,env(safe-area-inset-right))]"
  >
    <div class="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
      <p class="min-w-0 flex-1 text-sm text-text">
        {m.signup_bonus_offer({ tokens: bonusQuery.data.tokens })}
      </p>
      <button
        type="button"
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
        disabled={resendMutation.isPending}
        onclick={resendEmail}
      >
        {resendMutation.isPending ? m.auth_forgot_sending() : m.signup_bonus_banner_resend()}
      </button>
      <button
        type="button"
        class="rounded-lg p-2 text-text-muted hover:bg-bg"
        aria-label={m.signup_bonus_banner_dismiss()}
        onclick={dismiss}
      >
        <X size={17} />
      </button>
      {#if notice}<p class="w-full text-sm text-success">{notice}</p>{/if}
      {#if error}<p class="w-full text-sm text-danger" role="alert">{error}</p>{/if}
    </div>
  </aside>
{/if}
