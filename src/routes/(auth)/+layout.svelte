<script lang="ts">
  import type { Snippet } from 'svelte';
  import { createQuery } from '@tanstack/svelte-query';
  import { currentLegalQueryOptions } from '$lib/queries/legal';
  import AuthPageShell from '$lib/components/auth/AuthPageShell.svelte';

  let { children }: { children: Snippet } = $props();
  createQuery(() => currentLegalQueryOptions());
</script>

<AuthPageShell>
  {@render children()}
</AuthPageShell>
