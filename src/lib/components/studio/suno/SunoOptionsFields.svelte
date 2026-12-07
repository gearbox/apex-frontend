<script lang="ts">
  import {
    describedBy,
    issueId,
    issueMessage,
    type StudioValidationIssue,
  } from '$lib/studio/formErrors';
  import SunoControlsFields from './SunoControlsFields.svelte';
  import { validModel, type SunoOptions } from '$lib/studio/sunoOptions';
  import * as m from '$paraglide/messages';

  let {
    value = $bindable(),
    idPrefix,
    instrumental,
    modelSuggestions,
    issues = [],
    disabled = false,
  }: {
    value: SunoOptions;
    idPrefix: string;
    instrumental: boolean;
    modelSuggestions?: readonly string[];
    issues?: StudioValidationIssue[];
    disabled?: boolean;
  } = $props();

  let modelInputId = $derived(`${idPrefix}-model`);
  let modelListId = $derived(`${idPrefix}-model-suggestions`);
  let modelIssues = $derived(
    issues.filter((item) => item.path === 'suno.model' || item.path === 'model'),
  );
  let modelInvalid = $derived(!validModel(value.model ?? '') || modelIssues.length > 0);

  function chooseGender(gender: 'male' | 'female' | null) {
    value.vocalGender = gender;
  }
</script>

<div class="space-y-5">
  <div class="space-y-2">
    <label for={modelInputId} class="block font-medium">{m.suno_options_model()}</label>
    <input
      id={modelInputId}
      type="text"
      value={value.model ?? ''}
      list={modelSuggestions ? modelListId : undefined}
      {disabled}
      aria-invalid={modelInvalid}
      aria-describedby={describedBy(modelInputId, modelIssues, [
        `${modelInputId}-hint`,
        ...(!validModel(value.model ?? '') ? [`${modelInputId}-invalid`] : []),
      ])}
      class="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm disabled:opacity-60"
      oninput={(event) => (value.model = (event.currentTarget as HTMLInputElement).value || null)}
    />
    {#if modelSuggestions}
      <datalist id={modelListId}>
        {#each modelSuggestions as suggestion (suggestion)}
          <option value={suggestion}></option>
        {/each}
      </datalist>
    {/if}
    <p id={`${modelInputId}-hint`} class="text-sm text-text-muted">
      {m.suno_options_default_model_hint()}
    </p>
    {#if !validModel(value.model ?? '') && !modelIssues.length}
      <p id={`${modelInputId}-invalid`} class="text-sm text-danger">
        {m.suno_options_invalid_model()}
      </p>
    {/if}
    {#each modelIssues as issue, index (`${issue.code}-${index}`)}
      <p id={issueId(modelInputId, index)} class="text-sm text-danger">{issueMessage(issue)}</p>
    {/each}
  </div>

  <fieldset
    class="space-y-2"
    aria-describedby={instrumental ? `${idPrefix}-instrumental-note` : undefined}
  >
    <legend class="font-medium">{m.suno_generate_singer_legend()}</legend>
    <div class="flex flex-wrap gap-x-5 gap-y-2">
      <label class="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name={`${idPrefix}-singer`}
          checked={value.vocalGender === null}
          disabled={disabled || instrumental}
          onchange={() => chooseGender(null)}
        />
        {m.suno_generate_any()}
      </label>
      <label class="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name={`${idPrefix}-singer`}
          checked={value.vocalGender === 'male'}
          disabled={disabled || instrumental}
          onchange={() => chooseGender('male')}
        />
        {m.suno_generate_male()}
      </label>
      <label class="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name={`${idPrefix}-singer`}
          checked={value.vocalGender === 'female'}
          disabled={disabled || instrumental}
          onchange={() => chooseGender('female')}
        />
        {m.suno_generate_female()}
      </label>
    </div>
    {#if instrumental}
      <p id={`${idPrefix}-instrumental-note`} class="text-sm text-text-muted">
        {m.suno_options_instrumental_note()}
      </p>
      {#if value.vocalGender !== null}
        <button
          type="button"
          class="text-sm font-medium text-accent underline underline-offset-2 disabled:opacity-60"
          {disabled}
          onclick={() => chooseGender(null)}
        >
          {m.suno_options_clear_singer()}
        </button>
      {/if}
    {/if}
  </fieldset>

  <SunoControlsFields
    bind:value={value.controls}
    idPrefix={`${idPrefix}-controls`}
    advancedAllowed={true}
    {disabled}
  />
</div>
