<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { ApiRequestError } from '$lib/api/errors';
  import { currentUser } from '$lib/stores/auth';
  import { clientIdentity, redirectTarget, scopeDescriptions } from '$lib/integrations/mcpConnect';
  import {
    McpUnavailableError,
    mcpAuthorizationRequestQueryOptions,
    mcpDecisionMutationOptions,
    mcpKeys,
    type McpDecision,
  } from '$lib/queries/mcpConnect';
  import { componentSession } from '$lib/utils/sessionTracker';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  let { requestId }: { requestId: string } = $props();
  const queryClient = useQueryClient();
  const requestQuery = createQuery(() => mcpAuthorizationRequestQueryOptions(requestId));
  const decisionMutation = createMutation(() => mcpDecisionMutationOptions(requestId));
  const pageSession = componentSession();
  let decisionState = $state<'ready' | 'deciding' | 'sent' | 'expired' | 'error'>('ready');
  let pressedDecision = $state<McpDecision | null>(null);
  let sentRedirectKind = $state<'web' | 'loopback' | 'app' | null>(null);
  let notice = $state<'generic' | 'legal' | null>(null);

  let request = $derived(
    requestQuery.data && requestQuery.data !== 'expired' ? requestQuery.data : null,
  );
  let identity = $derived(
    request ? clientIdentity(request.client, m.mcp_connect_unnamed_app()) : null,
  );
  let target = $derived(
    request
      ? redirectTarget(request.client.redirect, {
          web: (host) => m.mcp_connect_redirect_web({ host }),
          loopback: () => m.mcp_connect_redirect_loopback(),
          app: (scheme) => m.mcp_connect_redirect_app({ scheme }),
        })
      : null,
  );
  let scopes = $derived(
    request ? scopeDescriptions(request.scopes, m.mcp_connect_scope_studio_read()) : [],
  );

  async function decide(decision: McpDecision): Promise<void> {
    if (!request || decisionState === 'deciding') return;
    const snapshot = {
      requestId,
      decision,
      redirectKind: request.client.redirect.kind,
    };
    const session = pageSession.capture();
    pressedDecision = snapshot.decision;
    notice = null;
    decisionState = 'deciding';
    try {
      const result = await decisionMutation.mutateAsync(snapshot.decision);
      if (!session.active) return;
      window.location.assign(result.redirect_to);
      sentRedirectKind = snapshot.redirectKind;
      decisionState = 'sent';
      queryClient.removeQueries({ queryKey: mcpKeys.request(snapshot.requestId) });
    } catch (error) {
      if (!session.active) return;
      if (error instanceof ApiRequestError) {
        if (error.status_code === 401) return;
        if (error.status_code === 404 && error.error === 'mcp_request_not_found') {
          decisionState = 'expired';
          return;
        }
        if (error.status_code === 428 && error.error === 'legal_acceptance_required') {
          decisionState = 'ready';
          notice = 'legal';
          return;
        }
        if (error.status_code === 400)
          console.error('mcp_connect.decision_failed', { status: 400 });
      }
      decisionState = 'error';
      notice = 'generic';
    }
  }

  function retry(): void {
    if (request) {
      decisionState = 'ready';
      notice = null;
    } else {
      void requestQuery.refetch();
    }
  }
</script>

{#if decisionState === 'expired' || requestQuery.data === 'expired'}
  <section class="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
    <h1 class="text-xl font-semibold text-text">{m.mcp_connect_expired()}</h1>
  </section>
{:else if requestQuery.isPending}
  <div
    class="w-full max-w-lg animate-pulse rounded-2xl border border-border bg-surface p-6"
    aria-label={m.common_loading()}
  >
    <h1 class="sr-only">{m.common_loading()}</h1>
    <div class="h-6 w-3/4 rounded bg-surface-hover"></div>
    <div class="mt-5 h-4 w-full rounded bg-surface-hover"></div>
    <div class="mt-3 h-4 w-2/3 rounded bg-surface-hover"></div>
    <div class="mt-8 h-10 w-full rounded bg-surface-hover"></div>
  </div>
{:else if requestQuery.error instanceof McpUnavailableError}
  <section class="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
    <h1 class="text-xl font-semibold text-text">{m.mcp_connect_unavailable()}</h1>
  </section>
{:else if request}
  <section
    class="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-text shadow-lg"
  >
    <h1 class="truncate text-xl font-semibold" title={identity?.title}>
      {m.mcp_connect_title({ title: identity?.title ?? '' })}
    </h1>
    <div class="mt-3 flex items-center gap-2">
      <span class="truncate font-medium">{identity?.title}</span>
      {#if identity?.verified}
        <span class="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-xs text-success"
          >{m.mcp_connect_verified()}</span
        >
      {:else}
        <span class="shrink-0 rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning"
          >{m.mcp_connect_unverified()}</span
        >
      {/if}
    </div>
    {#if !identity?.verified}
      <p class="mt-2 text-sm text-text-muted">{m.mcp_connect_unverified_explanation()}</p>
    {/if}
    <p class="mt-4 text-sm text-text-muted">{target?.label}</p>
    <div class="mt-5">
      <p class="text-sm font-semibold">{m.mcp_connect_permissions()}</p>
      <ul class="mt-2 list-disc space-y-2 pl-5 text-sm text-text-muted">
        {#each scopes as item (item.scope)}
          <li><span class="font-medium text-text">{item.scope}</span> — {item.description}</li>
        {/each}
      </ul>
    </div>
    <p class="mt-5 text-sm text-text-muted">
      {m.mcp_connect_signed_in_as({ email: $currentUser?.email ?? '' })}
    </p>
    {#if notice === 'legal'}
      <p
        class="mt-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm"
        role="status"
      >
        {m.mcp_connect_accept_updated_terms()}
      </p>
    {:else if notice === 'generic' || (requestQuery.isError && requestQuery.data)}
      <div
        class="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm"
        role="alert"
      >
        <span>{m.mcp_connect_error_notice()}</span>
        <button type="button" class="ml-2 font-semibold underline" onclick={retry}
          >{m.mcp_connect_try_again()}</button
        >
      </div>
    {/if}
    {#if decisionState === 'sent'}
      {#if sentRedirectKind === 'loopback' || sentRedirectKind === 'app'}
        <p class="mt-5 text-center text-sm text-text-muted" role="status">
          {m.mcp_connect_close_tab()}
        </p>
      {/if}
    {:else}
      <div class="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          aria-label={m.mcp_connect_deny()}
          class="rounded-lg border border-border px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          disabled={decisionState === 'deciding'}
          onclick={() => decide('deny')}
        >
          {#if decisionState === 'deciding' && pressedDecision === 'deny'}<Spinner
              size="sm"
            />{:else}{m.mcp_connect_deny()}{/if}
        </button>
        <button
          type="button"
          aria-label={m.mcp_connect_approve()}
          class="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-50"
          disabled={decisionState === 'deciding'}
          onclick={() => decide('approve')}
        >
          {#if decisionState === 'deciding' && pressedDecision === 'approve'}<Spinner
              size="sm"
              tone="inverse"
            />{:else}{m.mcp_connect_approve()}{/if}
        </button>
      </div>
    {/if}
  </section>
{:else}
  <section class="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
    <h1 class="text-xl font-semibold text-text">{m.mcp_connect_error_notice()}</h1>
    <button type="button" class="mt-3 font-semibold underline" onclick={retry}
      >{m.mcp_connect_try_again()}</button
    >
  </section>
{/if}
