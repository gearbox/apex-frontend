<script lang="ts">
  import { resolveHomeRoute } from '$lib/product/home';
  import { goto } from '$app/navigation';
  import { register, AuthError, AuthOperationCancelledError } from '$lib/api/auth';
  import { toAcceptedDocuments } from '$lib/api/legal';
  import { createSignupLegalForm } from '$lib/legal/signupLegalForm.svelte';
  import LegalAcceptanceFields from '$lib/components/legal/LegalAcceptanceFields.svelte';
  import OAuthProviderButtons from '$lib/components/auth/OAuthProviderButtons.svelte';
  import { appDisplayName, productInfo } from '$lib/stores/product';
  import { locale } from '$lib/stores/locale';
  import { updateUserLocale } from '$lib/api/user';
  import { page } from '$app/stores';
  import { safeReturnPath } from '$lib/utils/returnPath';
  import * as m from '$paraglide/messages';
  import { createQuery } from '@tanstack/svelte-query';
  import { publicSignupBonusQueryOptions } from '$lib/queries/billing';

  let email = $state('');
  let password = $state('');
  let displayName = $state('');
  let error = $state('');
  let loading = $state(false);
  const legalForm = createSignupLegalForm();
  let returnTo = $derived(safeReturnPath($page.url.searchParams.get('redirect')));
  const signupBonusQuery = createQuery(() => publicSignupBonusQueryOptions());
  let loginHref = $derived(returnTo ? `/login?redirect=${encodeURIComponent(returnTo)}` : '/login');

  // Only show email/password form if the product allows it (or product info not yet loaded)
  let allowsEmailPassword = $derived(
    !$productInfo || $productInfo.allowed_auth_methods.includes('email_password'),
  );
  let canSubmit = $derived(!loading && legalForm.canSubmit);

  async function handleSubmit(e: Event) {
    e.preventDefault();
    error = '';
    loading = true;

    try {
      await register(
        email,
        password,
        displayName || undefined,
        toAcceptedDocuments(legalForm.currentLegal),
      );
      // Fire-and-forget locale sync — never blocks register flow
      void updateUserLocale($locale);
      goto(returnTo ?? (await resolveHomeRoute()), { replaceState: true });
    } catch (err) {
      if (err instanceof AuthOperationCancelledError) {
        // A newer login/register attempt owns the auth boundary. It is not user-visible failure.
        return;
      }
      if (err instanceof AuthError) {
        if (err.error === 'legal_version_stale') {
          error = m.legal_version_stale();
          await legalForm.refresh();
        } else if (err.error === 'legal_acceptance_incomplete') {
          if (import.meta.env.DEV) console.error('Incomplete legal acceptance payload', err.detail);
          error = m.legal_acceptance_incomplete();
          await legalForm.refresh();
        } else if (err.error === 'email_exists') {
          error = 'An account with this email already exists.';
        } else {
          error = err.message;
        }
      } else {
        error = m.error_generic();
      }
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>Sign Up — {$appDisplayName}</title>
</svelte:head>

<div class="mx-auto w-full max-w-sm">
  <div class="mb-8 text-center">
    <h1 class="text-2xl font-bold text-accent">{$appDisplayName}</h1>
    <p class="mt-2 text-sm text-text-muted">{m.auth_register_title()}</p>
  </div>

  <OAuthProviderButtons {returnTo} showDivider={allowsEmailPassword} />

  {#if allowsEmailPassword}
    <form onsubmit={handleSubmit} class="flex flex-col gap-4">
      {#if error}
        <div class="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      {/if}

      {#if signupBonusQuery.data?.tokens}
        <p
          class="rounded-lg border border-accent/20 bg-accent/5 px-3 py-2 text-sm text-text-muted"
          role="note"
        >
          {m.signup_bonus_offer({ tokens: signupBonusQuery.data.tokens })}
        </p>
      {/if}

      <label class="flex flex-col gap-1.5">
        <span class="text-sm font-medium text-text">{m.auth_register_display_name()}</span>
        <input
          type="text"
          bind:value={displayName}
          autocomplete="name"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-dim focus:border-accent focus:outline-none"
          placeholder="Jane Doe"
        />
      </label>

      <label class="flex flex-col gap-1.5">
        <span class="text-sm font-medium text-text">{m.auth_register_email()}</span>
        <input
          type="email"
          bind:value={email}
          required
          autocomplete="email"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-dim focus:border-accent focus:outline-none"
          placeholder="you@example.com"
        />
      </label>

      <label class="flex flex-col gap-1.5">
        <span class="text-sm font-medium text-text">{m.auth_register_password()}</span>
        <input
          type="password"
          bind:value={password}
          required
          minlength={8}
          autocomplete="new-password"
          class="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-dim focus:border-accent focus:outline-none"
          placeholder="••••••••"
        />
      </label>

      {#if legalForm.currentLegalQuery.isError || legalForm.exactDocuments.error}
        <div class="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          <p>{m.legal_documents_load_error()}</p>
          <button class="mt-2 underline" type="button" onclick={legalForm.refresh}>
            {m.common_retry()}
          </button>
        </div>
      {:else if legalForm.currentLegal.length > 0}
        <LegalAcceptanceFields
          bind:this={legalForm.state.acceptanceFields}
          current={legalForm.currentLegal}
          bind:valid={legalForm.state.valid}
        />
        {#if legalForm.loading}
          <p class="text-xs text-text-dim">{m.legal_documents_loading()}</p>
        {/if}
      {/if}

      <button
        type="submit"
        disabled={!canSubmit}
        class="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {loading ? m.auth_register_creating() : m.auth_register_submit()}
      </button>
    </form>
  {:else}
    <p class="text-center text-sm text-text-muted">
      Email/password registration is not available for this product.
    </p>
  {/if}

  <p class="mt-6 text-center text-sm text-text-muted">
    {m.auth_register_has_account()}
    <a href={loginHref} class="font-medium text-accent hover:underline">{m.auth_register_login()}</a
    >
  </p>
</div>
