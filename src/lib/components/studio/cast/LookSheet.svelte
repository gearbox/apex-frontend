<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { components } from '$lib/api/types';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import Media from '$lib/media/Media.svelte';
  import { lookDiffers } from '$lib/queries/studioCast';
  import { normalizeText } from '$lib/studio/normalize';
  import { codePointLength } from '$lib/studio/text';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import * as m from '$paraglide/messages';

  type CastMember = components['schemas']['CastMemberOut'];
  type CastLook = components['schemas']['CastLookOut'];
  export type LookSheetMode = { kind: 'create' } | { kind: 'edit'; look: CastLook };

  let {
    member,
    memberGone,
    mode,
    isPending,
    serverFields,
    serverMessage,
    onclose,
    onsave,
  }: {
    member: CastMember;
    memberGone: boolean;
    mode: LookSheetMode;
    isPending: boolean;
    serverFields: Partial<Record<'name' | 'references', string>>;
    serverMessage: string;
    onclose: () => void;
    onsave: (value: { name: string; referenceIds: string[] }) => void;
  } = $props();

  let name = $state(untrack(() => (mode.kind === 'edit' ? mode.look.name : '')));
  let selected = $state(
    untrack(() => new SvelteSet(mode.kind === 'edit' ? mode.look.reference_ids : [])),
  );
  let selectedReferenceRemoved = $state(false);
  let references = $derived([...member.references].sort((a, b) => a.position - b.position));
  let currentLook = $derived(
    mode.kind === 'edit' ? member.looks.find((look) => look.id === mode.look.id) : undefined,
  );
  let lookDeletedElsewhere = $derived(mode.kind === 'edit' && !currentLook);
  let lookChangedElsewhere = $derived(
    mode.kind === 'edit' && currentLook ? lookDiffers(member, currentLook, mode.look) : false,
  );
  let locked = $derived(memberGone || lookDeletedElsewhere);
  let normalizedName = $derived(normalizeText(name));
  let nameLength = $derived(codePointLength(normalizedName));
  let nameValid = $derived(nameLength > 0 && nameLength <= STUDIO_LIMITS.castLookName);
  let nameDescribedBy = $derived(
    [
      'cast-look-name-count',
      !nameValid ? 'cast-look-name-help' : '',
      serverFields.name ? 'cast-look-name-error' : '',
    ]
      .filter(Boolean)
      .join(' '),
  );
  let title = $derived(
    mode.kind === 'create' ? m.studio_cast_look_new_title() : m.studio_cast_look_edit(),
  );

  // Member refetches keep the typed name and surviving selection. Removed checked references
  // leave the selection so Save always reflects the list currently visible in the sheet.
  $effect(() => {
    const currentIds = new Set(member.references.map((reference) => reference.id));
    let removed = false;
    for (const referenceId of selected) {
      if (currentIds.has(referenceId)) continue;
      selected.delete(referenceId);
      removed = true;
    }
    if (removed) selectedReferenceRemoved = true;
  });

  function toggleReference(referenceId: string, checked: boolean): void {
    if (checked) selected.add(referenceId);
    else selected.delete(referenceId);
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (isPending || memberGone || !nameValid || selected.size === 0) return;
    onsave({ name: normalizedName, referenceIds: [...selected] });
  }
</script>

<Sheet
  labelledby="cast-look-sheet-title"
  initialFocusSelector="#cast-look-name"
  onclose={() => {
    if (!isPending) onclose();
  }}
>
  <form class="space-y-5" aria-busy={isPending} onsubmit={submit}>
    <header class="flex items-start justify-between gap-4">
      <h2 id="cast-look-sheet-title" class="font-display text-xl font-semibold text-text">
        {title}
      </h2>
      <button
        type="button"
        class="min-h-11 rounded-lg px-3 text-sm text-text-muted underline"
        disabled={isPending}
        onclick={onclose}>{m.common_cancel()}</button
      >
    </header>

    {#if memberGone}
      <p
        role="alert"
        class="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        {m.studio_cast_member_gone()}
      </p>
    {/if}

    {#if lookDeletedElsewhere}
      <p
        role="alert"
        class="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        {m.studio_cast_look_deleted_elsewhere()}
      </p>
    {:else if lookChangedElsewhere}
      <p
        role="status"
        class="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning"
      >
        {m.studio_cast_look_changed_elsewhere()}
      </p>
    {/if}

    {#if serverMessage}
      <p
        role="alert"
        class="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        {serverMessage}
      </p>
    {/if}

    <div class="space-y-2">
      <label for="cast-look-name" class="text-sm font-semibold text-text">
        {m.studio_cast_look_name()}
      </label>
      <input
        id="cast-look-name"
        bind:value={name}
        readonly={isPending || locked}
        maxlength={STUDIO_LIMITS.castLookName * 4}
        aria-invalid={Boolean(serverFields.name) || undefined}
        aria-describedby={nameDescribedBy}
        class="min-h-11 w-full rounded-xl border border-border bg-bg px-3 text-text focus:border-accent focus:outline-none"
      />
      <p id="cast-look-name-count" class="text-xs text-text-muted">
        {m.studio_cast_look_name_count({ count: String(nameLength) })}
      </p>
      {#if !normalizedName}
        <p id="cast-look-name-help" class="text-sm text-text-muted">
          {m.studio_cast_look_name_required()}
        </p>
      {:else if nameLength > STUDIO_LIMITS.castLookName}
        <p id="cast-look-name-help" class="text-sm text-text-muted">
          {m.studio_cast_look_name_too_long()}
        </p>
      {/if}
      {#if serverFields.name}
        <p id="cast-look-name-error" role="alert" class="text-sm text-danger">
          {serverFields.name}
        </p>
      {/if}
    </div>

    <fieldset class="space-y-3" disabled={isPending || locked}>
      <legend class="mb-2 text-sm font-semibold text-text"
        >{m.studio_cast_references_heading()}</legend
      >
      {#if references.length === 0}
        <p class="text-sm text-text-muted">{m.studio_cast_no_references()}</p>
      {:else}
        <ul class="space-y-2">
          {#each references as reference (reference.id)}
            <li>
              <label
                class="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-border bg-surface p-2 has-[:checked]:border-accent has-[:checked]:bg-accent/5"
              >
                <input
                  type="checkbox"
                  checked={selected.has(reference.id)}
                  disabled={isPending || locked}
                  onchange={(event) =>
                    toggleReference(
                      reference.id,
                      (event.currentTarget as HTMLInputElement).checked,
                    )}
                  class="h-5 w-5 shrink-0 accent-accent"
                />
                <Media
                  media={reference.media}
                  alt=""
                  sizes="3rem"
                  class="h-12 w-12 shrink-0 rounded-lg object-cover"
                />
                <span class="min-w-0 truncate text-sm font-medium text-text">{reference.label}</span
                >
              </label>
            </li>
          {/each}
        </ul>
      {/if}
    </fieldset>
    {#if selected.size === 0}
      <p role="status" class="text-sm text-text-muted">{m.studio_cast_look_select_reference()}</p>
    {/if}
    {#if selectedReferenceRemoved}
      <p role="status" class="text-sm text-warning">{m.studio_cast_look_reference_removed()}</p>
    {/if}
    {#if serverFields.references}
      <p role="alert" class="text-sm text-danger">{serverFields.references}</p>
    {/if}

    <div class="flex justify-end border-t border-border pt-4">
      <button
        type="submit"
        class="min-h-11 rounded-xl bg-accent px-5 font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-50"
        disabled={isPending || locked || !nameValid || selected.size === 0}
      >
        {isPending ? m.studio_saving() : m.common_save()}
      </button>
    </div>
  </form>
</Sheet>
