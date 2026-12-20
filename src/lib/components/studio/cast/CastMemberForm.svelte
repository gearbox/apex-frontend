<!-- disabled blocks submission while leaving fields editable. -->
<!-- locked makes fields read-only and marks the form busy during submission. -->
<script lang="ts">
  import { codePointLength } from '$lib/studio/text';
  import { normalizeBlock, normalizeText } from '$lib/studio/normalize';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { describedBy } from '$lib/studio/formErrors';
  import type { CastField } from '$lib/studio/castErrors';
  import * as m from '$paraglide/messages';

  export interface CastMemberFormValue {
    name: string;
    appearance: string;
    description: string;
  }
  export interface CastMemberFormPayload {
    name: string;
    appearance: string | null;
    description: string | null;
  }

  let {
    value = $bindable(),
    serverFields = {},
    serverMessage = '',
    disabled = false,
    locked = false,
    submitLabel = m.common_save(),
    onsubmit,
    onnameinput,
  }: {
    value: CastMemberFormValue;
    serverFields?: Partial<Record<CastField, string>>;
    serverMessage?: string;
    /** Blocks only submission; fields remain editable. */
    disabled?: boolean;
    /** Makes fields read-only and marks the form busy while submission is in flight. */
    locked?: boolean;
    submitLabel?: string;
    onsubmit: (payload: CastMemberFormPayload) => void | Promise<void>;
    onnameinput?: () => void;
  } = $props();

  let nameValue = $derived(normalizeText(value.name));
  let appearanceValue = $derived(normalizeText(value.appearance));
  let descriptionValue = $derived(normalizeBlock(value.description) ?? '');
  let nameLength = $derived(codePointLength(nameValue));
  let appearanceLength = $derived(codePointLength(appearanceValue));
  let descriptionLength = $derived(codePointLength(descriptionValue));
  let nameTouched = $state(false);
  let nameError = $derived(
    serverFields.name ?? (nameTouched && !nameValue ? m.studio_cast_name_required() : ''),
  );
  let appearanceError = $derived(serverFields.appearance ?? '');
  let descriptionError = $derived(serverFields.description ?? '');
  let tooLong = $derived(
    nameLength > STUDIO_LIMITS.castName ||
      appearanceLength > STUDIO_LIMITS.castAppearance ||
      descriptionLength > STUDIO_LIMITS.castDescription,
  );

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (disabled || locked || tooLong || !nameValue) return;
    void onsubmit({
      name: nameValue,
      appearance: appearanceValue || null,
      description: descriptionValue || null,
    });
  }
</script>

<form class="space-y-5" aria-busy={locked ? 'true' : undefined} onsubmit={submit}>
  <div>
    <label for="cast-member-name" class="mb-2 block text-sm font-semibold text-text">
      {m.studio_cast_name_label()}
    </label>
    <input
      id="cast-member-name"
      bind:value={value.name}
      readonly={locked}
      required
      aria-invalid={!!serverFields.name ||
        (nameTouched && !nameValue) ||
        nameLength > STUDIO_LIMITS.castName}
      aria-describedby={describedBy('cast-member-name', nameError ? [nameError] : [], [
        'cast-member-name-count',
      ])}
      oninput={(event) => {
        onnameinput?.();
        if (!normalizeText(event.currentTarget.value)) nameTouched = true;
      }}
      onblur={() => (nameTouched = true)}
      class="w-full rounded-xl border border-border bg-bg px-4 py-3 text-sm text-text outline-none focus:border-accent"
    />
    <p
      id="cast-member-name-count"
      class="mt-1 text-xs {nameLength > STUDIO_LIMITS.castName ? 'text-danger' : 'text-text-dim'}"
    >
      {nameLength} / {STUDIO_LIMITS.castName}
    </p>
    {#if nameError}
      <p id="cast-member-name-issue-0" class="mt-1 text-xs text-danger" role="alert">{nameError}</p>
    {/if}
  </div>

  <div>
    <label for="cast-member-appearance" class="mb-2 block text-sm font-semibold text-text">
      {m.studio_cast_appearance_label()}
    </label>
    <p id="cast-member-appearance-hint" class="mb-2 text-sm text-text-muted">
      {m.studio_cast_appearance_hint()}
    </p>
    <textarea
      id="cast-member-appearance"
      bind:value={value.appearance}
      readonly={locked}
      rows="2"
      aria-invalid={!!appearanceError || appearanceLength > STUDIO_LIMITS.castAppearance}
      aria-describedby={describedBy(
        'cast-member-appearance',
        appearanceError ? [appearanceError] : [],
        ['cast-member-appearance-hint', 'cast-member-appearance-count'],
      )}
      class="w-full resize-y rounded-xl border border-border bg-bg px-4 py-3 text-sm leading-6 text-text outline-none focus:border-accent"
    ></textarea>
    <p
      id="cast-member-appearance-count"
      class="mt-1 text-xs {appearanceLength > STUDIO_LIMITS.castAppearance
        ? 'text-danger'
        : 'text-text-dim'}"
    >
      {appearanceLength} / {STUDIO_LIMITS.castAppearance}
    </p>
    {#if appearanceError}<p
        id="cast-member-appearance-issue-0"
        class="mt-1 text-xs text-danger"
        role="alert"
      >
        {appearanceError}
      </p>{/if}
  </div>

  <div>
    <label for="cast-member-description" class="mb-2 block text-sm font-semibold text-text">
      {m.studio_cast_description_label()}
    </label>
    <textarea
      id="cast-member-description"
      bind:value={value.description}
      readonly={locked}
      rows="5"
      aria-invalid={!!descriptionError || descriptionLength > STUDIO_LIMITS.castDescription}
      aria-describedby={describedBy(
        'cast-member-description',
        descriptionError ? [descriptionError] : [],
        ['cast-member-description-count'],
      )}
      class="w-full resize-y rounded-xl border border-border bg-bg px-4 py-3 text-sm leading-6 text-text outline-none focus:border-accent"
    ></textarea>
    <p
      id="cast-member-description-count"
      class="mt-1 text-xs {descriptionLength > STUDIO_LIMITS.castDescription
        ? 'text-danger'
        : 'text-text-dim'}"
    >
      {descriptionLength} / {STUDIO_LIMITS.castDescription}
    </p>
    {#if descriptionError}<p
        id="cast-member-description-issue-0"
        class="mt-1 text-xs text-danger"
        role="alert"
      >
        {descriptionError}
      </p>{/if}
  </div>

  {#if serverMessage}<p
      class="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger"
      role="alert"
    >
      {serverMessage}
    </p>{/if}
  <div class="flex justify-end border-t border-border pt-4">
    <button
      type="submit"
      disabled={disabled || locked || tooLong || !nameValue}
      class="min-h-11 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-bg disabled:opacity-50"
    >
      {submitLabel}
    </button>
  </div>
</form>
