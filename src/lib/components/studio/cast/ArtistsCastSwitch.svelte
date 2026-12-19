<script lang="ts">
  import { page } from '$app/stores';
  import { ROUTES } from '$lib/utils/routes';
  import * as m from '$paraglide/messages';

  let castActive = $derived(
    $page.url.pathname === ROUTES.cast || $page.url.pathname.startsWith(`${ROUTES.cast}/`),
  );
</script>

<nav
  class="mb-6 flex w-fit gap-1 rounded-xl border border-border bg-surface p-1"
  aria-label={m.studio_cast_switch_aria()}
>
  <a
    href={ROUTES.artists}
    aria-current={!castActive ? 'page' : undefined}
    class="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold {castActive
      ? 'text-text-muted hover:bg-surface-hover'
      : 'bg-accent text-bg'}"
  >
    {m.artists_title()}
  </a>
  <a
    href={ROUTES.cast}
    aria-current={castActive ? 'page' : undefined}
    class="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold {castActive
      ? 'bg-accent text-bg'
      : 'text-text-muted hover:bg-surface-hover'}"
  >
    {m.studio_cast_title()}
  </a>
</nav>
