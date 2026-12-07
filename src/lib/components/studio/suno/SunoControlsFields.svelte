<script lang="ts">
  import {
    fromPercent,
    percentOf,
    SUNO_CONTROL_DEFAULT_PERCENT,
    SUNO_VARIETY_MAX,
    sunoVarietyLabel,
    type SunoControlValues,
  } from '$lib/studio/sunoOptions';
  import * as m from '$paraglide/messages';

  let {
    value = $bindable(),
    idPrefix,
    advancedAllowed,
    disabled = false,
    onvaluechange,
    onedit,
  }: {
    value: SunoControlValues;
    idPrefix: string;
    advancedAllowed: boolean;
    disabled?: boolean;
    onvaluechange?: (value: SunoControlValues) => void;
    onedit?: () => void;
  } = $props();
  function update(next: SunoControlValues) {
    if (onvaluechange) onvaluechange(next);
    else Object.assign(value, next);
    onedit?.();
  }

  function setWeirdness(enabled: boolean) {
    update({
      ...value,
      weirdness: enabled ? fromPercent(SUNO_CONTROL_DEFAULT_PERCENT) : null,
    });
  }

  function changeWeirdness(event: Event) {
    update({
      ...value,
      weirdness: fromPercent(Number((event.currentTarget as HTMLInputElement).value)),
    });
  }

  function setStyleInfluence(enabled: boolean) {
    update({
      ...value,
      styleInfluence: enabled ? fromPercent(SUNO_CONTROL_DEFAULT_PERCENT) : null,
    });
  }

  function changeStyleInfluence(event: Event) {
    update({
      ...value,
      styleInfluence: fromPercent(Number((event.currentTarget as HTMLInputElement).value)),
    });
  }

  function changeVariety(event: Event) {
    const selected = (event.currentTarget as HTMLSelectElement).value;
    update({ ...value, variety: selected === '' ? null : Number(selected) });
  }
</script>

<div class="space-y-4">
  {#each ['weirdness', 'styleInfluence'] as key (key)}
    {@const isWeirdness = key === 'weirdness'}
    {@const id = `${idPrefix}-${key}`}
    {@const setting = isWeirdness ? value.weirdness : value.styleInfluence}
    <div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <label for={id} class="font-medium">
          {isWeirdness ? m.suno_options_weirdness() : m.suno_options_style_influence()}
        </label>
        <label class="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            aria-label={`${m.suno_options_set()} ${isWeirdness ? m.suno_options_weirdness() : m.suno_options_style_influence()}`}
            aria-describedby={!advancedAllowed ? `${idPrefix}-not-on-plan` : undefined}
            checked={setting !== null}
            disabled={disabled || !advancedAllowed}
            onchange={(event) =>
              isWeirdness
                ? setWeirdness((event.currentTarget as HTMLInputElement).checked)
                : setStyleInfluence((event.currentTarget as HTMLInputElement).checked)}
          />
          {m.suno_options_set()}
        </label>
      </div>
      <div class="flex items-center gap-3">
        <input
          {id}
          type="range"
          min="0"
          max="100"
          step="1"
          value={setting === null ? 0 : percentOf(setting)}
          disabled={disabled || !advancedAllowed || setting === null}
          aria-valuetext={setting === null ? m.suno_options_not_set() : `${percentOf(setting)}%`}
          aria-describedby={!advancedAllowed ? `${idPrefix}-not-on-plan` : undefined}
          class="min-w-0 flex-1 accent-accent disabled:opacity-60"
          oninput={(event) => (isWeirdness ? changeWeirdness(event) : changeStyleInfluence(event))}
        />
        <output for={id} class="w-12 text-right text-sm tabular-nums">
          {setting === null ? m.suno_options_not_set() : `${percentOf(setting)}%`}
        </output>
      </div>
    </div>
  {/each}

  <div class="space-y-2">
    <label for={`${idPrefix}-variety`} class="font-medium">{m.suno_options_variety()}</label>
    <select
      id={`${idPrefix}-variety`}
      value={value.variety === null ? '' : String(value.variety)}
      {disabled}
      class="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm disabled:opacity-60"
      onchange={changeVariety}
    >
      <option value="">{m.suno_options_not_set()}</option>
      {#each Array.from({ length: SUNO_VARIETY_MAX + 1 }, (_, index) => index) as variety (variety)}
        <option value={String(variety)}>{sunoVarietyLabel(variety)}</option>
      {/each}
    </select>
  </div>

  {#if !advancedAllowed}
    <p id={`${idPrefix}-not-on-plan`} class="text-sm text-text-muted">
      {m.suno_option_not_on_plan()}
    </p>
  {/if}
</div>
