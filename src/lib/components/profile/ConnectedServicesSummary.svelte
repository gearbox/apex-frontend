<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { sunoConnectionQueryOptions, sunoState } from '$lib/queries/sunoLink';
  import { ROUTES } from '$lib/utils/routes';
  import * as m from '$paraglide/messages';

  const sunoQuery = createQuery(() => sunoConnectionQueryOptions());
  let sunoConnectionState = $derived(sunoState(sunoQuery));

  function status(state: ReturnType<typeof sunoState>): string {
    return state === 'active'
      ? m.profile_connected_apps_status_connected()
      : state === 'reauth'
        ? m.profile_connected_apps_status_reauth()
        : state === 'loading'
          ? m.common_loading()
          : state === 'error'
            ? m.profile_connected_apps_status_error()
            : m.profile_connected_apps_status_not_connected();
  }

  const services = [
    {
      id: 'suno',
      label: () => m.profile_connected_apps_suno(),
      status: () => status(sunoConnectionState),
    },
  ] as const;
</script>

<div class="space-y-3">
  <p class="text-sm font-semibold text-text">{m.profile_connected_apps_services_group()}</p>
  <ul class="divide-y divide-border rounded-xl border border-border">
    {#each services as service (service.id)}
      <li class="flex items-center justify-between gap-3 p-4">
        <div>
          <p class="font-medium text-text">{service.label()}</p>
          <p class="mt-1 text-sm text-text-muted">{service.status()}</p>
        </div>
        <a
          class="shrink-0 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-surface-hover"
          href={ROUTES.studioIntegrations}>{m.profile_connected_apps_manage()}</a
        >
      </li>
    {/each}
  </ul>
</div>
