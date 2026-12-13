<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { get } from 'svelte/store';
  import { createQuery } from '@tanstack/svelte-query';
  import AuthPageShell from '$lib/components/auth/AuthPageShell.svelte';
  import LegalReacceptanceModal from '$lib/components/legal/LegalReacceptanceModal.svelte';
  import ToastContainer from '$lib/components/ui/ToastContainer.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import { currentAuthStatus, currentUser } from '$lib/stores/auth';
  import { initAuth } from '$lib/api/auth';
  import { currentLegalQueryOptions } from '$lib/queries/legal';
  import { legalReacceptanceRequired } from '$lib/stores/legal';
  import * as m from '$paraglide/messages';

  let { children }: { children: Snippet } = $props();
  let checking = $state(true);
  createQuery(() => currentLegalQueryOptions());

  onMount(async () => {
    if (get(currentAuthStatus) === 'unknown') await initAuth();
    checking = false;
  });

  $effect(() => {
    if (!checking && $currentAuthStatus === 'unauthenticated') {
      const returnTo = $page.url.pathname + $page.url.search;
      goto(`/login?redirect=${encodeURIComponent(returnTo)}`, { replaceState: true });
    }
  });
</script>

<AuthPageShell>
  {#if checking || $currentAuthStatus === 'unknown'}
    <div class="flex justify-center" role="status"><Spinner label={m.common_loading()} /></div>
  {:else if $currentAuthStatus === 'authenticated' && $currentUser}
    {@render children()}
  {/if}
</AuthPageShell>

{#if $legalReacceptanceRequired}<LegalReacceptanceModal />{/if}
<ToastContainer />
