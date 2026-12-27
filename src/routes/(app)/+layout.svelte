<script lang="ts">
  import { onMount, onDestroy, type Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { currentAuthStatus, currentUser } from '$lib/stores/auth';
  import { get } from 'svelte/store';
  import { initAuth } from '$lib/api/auth';
  import { probeStudio } from '$lib/product/capabilities';
  import { navigationRequires } from '$lib/navigation/resolved';
  import { productProfile } from '$lib/product/profile';
  import { EventStreamService } from '$lib/services/eventStream';
  import * as contentCookieService from '$lib/services/contentCookie';
  import * as m from '$paraglide/messages';
  import SessionCreditBanner from '$lib/components/layout/SessionCreditBanner.svelte';
  import { startProfileVerificationFocusRefresh } from '$lib/services/profileVerificationFocus';
  import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
  import SystemBanner from '$lib/components/ui/SystemBanner.svelte';
  import OfflineBanner from '$lib/components/ui/OfflineBanner.svelte';
  import InstallPromptSheet from '$lib/components/pwa/InstallPromptSheet.svelte';
  import PushNudgeBanner from '$lib/components/pwa/PushNudgeBanner.svelte';
  import { pushNudge } from '$lib/stores/pushNudge.svelte';
  import { pushSubscription } from '$lib/stores/pushSubscription.svelte';
  import { pushNudgeLaunch } from '$lib/stores/pushNudgeLaunch';
  import { isStandalone } from '$lib/utils/platform';
  import { startPendingPaymentsStorageListener } from '$lib/stores/pendingPayments';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import { currentLegalQueryOptions } from '$lib/queries/legal';
  import AccountOverlays from '$lib/components/layout/AccountOverlays.svelte';
  import { clearSunoReturn, takeSunoReturn } from '$lib/integrations/sunoReturn';
  import { sunoReturnToast } from '$lib/integrations/sunoErrors';
  import { sunoKeys } from '$lib/queries/sunoLink';
  import { addToast } from '$lib/stores/toasts';

  let { children }: { children: Snippet } = $props();
  let checking = $state(true);
  let sunoReturnHandled = false;

  const queryClient = useQueryClient();
  // Keeps the shared legal-navigation store in sync with the product's `/current` response.
  createQuery(() => currentLegalQueryOptions());
  let eventStream: EventStreamService | null = null;
  let eventStreamUserId: string | undefined;
  let pushInitializedForUserId: string | undefined;
  let disposePushSubscription: (() => void) | undefined;
  let stopPendingPaymentStorageListener: (() => void) | undefined;

  onMount(async () => {
    stopPendingPaymentStorageListener = startPendingPaymentsStorageListener();
    if (get(currentAuthStatus) === 'unknown') await initAuth();
    checking = false;
  });

  $effect(() => {
    if (checking || $currentAuthStatus === 'unknown' || sunoReturnHandled) return;
    sunoReturnHandled = true;
    if ($currentAuthStatus !== 'authenticated') {
      clearSunoReturn();
      return;
    }
    const result = takeSunoReturn();
    if (result) {
      void queryClient.invalidateQueries({ queryKey: sunoKeys.connection() });
      if (result.outcome.kind === 'connected') {
        queryClient.removeQueries({ queryKey: sunoKeys.voices() });
        void queryClient.invalidateQueries({ queryKey: sunoKeys.account() });
      }
      addToast(sunoReturnToast(result.outcome));
    }
  });

  // SSE lifecycle — connect when authenticated, disconnect when not
  $effect(() => {
    if (checking) return;

    if (
      $currentAuthStatus === 'authenticated' &&
      navigationRequires($productProfile.navigation, 'studio')
    ) {
      void probeStudio();
    }
  });

  $effect(() => {
    if (checking) return;

    const userId = $currentUser?.id;
    if ($currentAuthStatus === 'authenticated' && userId) {
      // An EventStreamService captures its user ID and auth epoch. Never carry an A instance
      // into B, even briefly: dispose it before creating B's independently bound connection.
      if (eventStream && eventStreamUserId !== userId) {
        eventStream.dispose();
        eventStream = null;
      }
      if (!eventStream) {
        eventStream = new EventStreamService({ queryClient, userId });
        eventStreamUserId = userId;
      }
      void eventStream.connect();

      if (pushInitializedForUserId !== userId) {
        disposePushSubscription?.();
        pushNudge.reset();
        pushNudgeLaunch.reset();
        pushInitializedForUserId = userId;
        disposePushSubscription = pushSubscription.init(userId);
      }
    } else {
      eventStream?.dispose();
      eventStream = null;
      eventStreamUserId = undefined;
      disposePushSubscription?.();
      disposePushSubscription = undefined;
      pushInitializedForUserId = undefined;
      pushNudge.reset();
      pushNudgeLaunch.reset();
      pushSubscription.reset();
    }
  });

  // Standalone-launch push nudge — evaluate once per user, after that user's
  // initial push sync has settled. pushSubscription.initialSyncComplete is read
  // (transitively, via pushNudgeLaunch.evaluate) so this effect reruns when it flips.
  $effect(() => {
    if (checking) return;
    pushNudgeLaunch.evaluate({
      userId: $currentUser?.id,
      authenticated: $currentAuthStatus === 'authenticated',
      standalone: isStandalone(),
    });
  });

  onDestroy(() => {
    eventStream?.dispose();
    eventStream = null;
    eventStreamUserId = undefined;
    disposePushSubscription?.();
    disposePushSubscription = undefined;
    stopPendingPaymentStorageListener?.();
    stopPendingPaymentStorageListener = undefined;
    pushSubscription.reset();
    pushNudgeLaunch.reset();
    contentCookieService.stop();
  });

  // Content-cookie keep-alive (C4) — intentionally a separate effect from the SSE/push one
  // above, which must not be touched. Its internal visibilitychange/pageshow resume-check (see
  // contentCookie.ts) briefly pauses TanStack Query's reconnect-triggered refetching while it
  // runs, so a revoked session's clearAuth() → resetAppState() purges the query cache and the
  // SW's content-media cache before a suspended Library grid could repaint from either (C5).
  $effect(() => {
    if (checking) return;

    if ($currentAuthStatus === 'authenticated') {
      contentCookieService.start();
    } else {
      contentCookieService.stop();
    }
  });

  // Here rather than in the banner: a user may return from the email to a workspace, which has none.
  const emailUnverified = $derived($currentUser?.email_verified === false);
  $effect(() => {
    if (emailUnverified) return startProfileVerificationFocusRefresh();
  });

  // Redirect when auth resolves to unauthenticated
  $effect(() => {
    if (!checking && $currentAuthStatus === 'unauthenticated') {
      const redirect = encodeURIComponent($page.url.pathname + $page.url.search);
      goto(`/login?redirect=${redirect}`, { replaceState: true });
    }
  });
</script>

{#if checking || $currentAuthStatus === 'unknown'}
  <!-- Auth check skeleton -->
  <div class="flex min-h-dvh items-center justify-center bg-bg">
    <div class="flex flex-col items-center gap-3">
      <Spinner size="2xl" />
      <p class="text-sm text-text-dim">{m.common_loading()}</p>
    </div>
  </div>
{:else}
  <div class="app-viewport">
    <SystemBanner />
    <OfflineBanner />
    {@render children()}
  </div>
  <SessionCreditBanner />
  <ToastContainer />
  <InstallPromptSheet />
  <PushNudgeBanner />
  <AccountOverlays />
{/if}

<style>
  .app-viewport {
    display: flex;
    flex-direction: column;
    height: 100dvh; /* pre-JS fallback */
    height: var(--app-height, 100dvh);
    overflow: hidden;
  }
</style>
