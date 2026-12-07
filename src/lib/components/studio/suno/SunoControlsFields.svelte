<script lang="ts">
  import {
    fromPercent,
    percentOf,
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
    onedit,
  }: {
    value: SunoControlValues;
    idPrefix: string;
    advancedAllowed: boolean;
    disabled?: boolean;
    onedit?: () => void;
  } = $props();

  function setWeirdness(enabled: boolean) {
    value.weirdness = enabled ? 0 : null;
    onedit?.();
  }

  function changeWeirdness(event: Event) {
    value.weirdness = fromPercent(Number((event.currentTarget as HTMLInputElement).value));
    onedit?.();
  }

  function setStyleInfluence(enabled: boolean) {
    value.styleInfluence = enabled ? 0 : null;
    onedit?.();
  }

  function changeStyleInfluence(event: Event) {
    value.styleInfluence = fromPercent(Number((event.currentTarget as HTMLInputElement).value));
    onedit?.();
  }

  function changeVariety(event: Event) {
    const selected = (event.currentTarget as HTMLSelectElement).value;
    value.variety = selected === '' ? null : Number(selected);
    onedit?.();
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
          aria-valuetext={`${percentOf(setting ?? 0)}%`}
          aria-describedby={!advancedAllowed ? `${idPrefix}-not-on-plan` : undefined}
          class="min-w-0 flex-1 accent-accent disabled:opacity-60"
          oninput={(event) =>
            isWeirdness ? changeWeirdness(event) : changeStyleInfluence(event)}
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
      disabled={disabled}
      class="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm disabled:opacity-60"
      onchange={changeVariety}
    >
      <option value="">{m.suno_options_not_set()}</option>
      {#each Array.from({ length: SUNO_VARIETY_MAX + 1 }, (_, index) => index) as variety (variety)}
        <option value={variety}>{sunoVarietyLabel(variety)}</option>
      {/each}
    </select>
  </div>

  {#if !advancedAllowed}
    <p id={`${idPrefix}-not-on-plan`} class="text-sm text-text-muted">
      {m.suno_option_not_on_plan()}
    </p>
  {/if}
</div>
