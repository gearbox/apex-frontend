<script lang="ts">
  import type { components } from '$lib/api/types';
  import { sectionDisplayName } from '$lib/studio/sections';
  import { optionsFromPlan } from '$lib/studio/sunoOptions';
  import SunoOptionsSummary from './suno/SunoOptionsSummary.svelte';
  import * as m from '$paraglide/messages';

  type PlanDocument = components['schemas']['PlanDocument'];
  type LyricsDocument = components['schemas']['LyricsDocument'];
  type PlanSection = components['schemas']['PlanSection'];
  type LyricsSection = components['schemas']['LyricsSection'];
  type LyricLine = components['schemas']['LyricLine'];
  interface LyricsSelection {
    sections: ReadonlySet<string>;
    lines: ReadonlyMap<string, ReadonlySet<number>>;
    toggleSection: (id: string) => void;
    toggleLine: (id: string, line: number) => void;
  }
  let {
    plan,
    lyrics,
    emptyPlan = m.studio_no_plan(),
    emptyLyrics = m.studio_no_lyrics(),
    selection = null,
    lineNotes,
  }: {
    plan: PlanDocument | null;
    lyrics: LyricsDocument | null;
    emptyPlan?: string;
    emptyLyrics?: string;
    selection?: LyricsSelection | null;
    lineNotes?: ReadonlyMap<string, ReadonlyMap<number, string[]>>;
  } = $props();
  const id = $props.id();
  let sections = $derived((plan?.sections ?? []) as PlanSection[]);
  let linesBySection = $derived(
    new Map<string, LyricLine[]>(
      ((lyrics?.sections ?? []) as LyricsSection[]).map((entry) => [
        entry.section_id,
        entry.lines as LyricLine[],
      ]),
    ),
  );
</script>

{#if plan}
  <div class="space-y-8">
    <section aria-labelledby={`document-plan-heading-${id}`}>
      <h2 id={`document-plan-heading-${id}`} class="font-display text-xl font-semibold">
        {m.studio_plan_chip()}
      </h2>
      {#if plan.tempo_bpm || plan.instrumental}
        <p class="mt-3 text-sm text-text-muted">
          {#if plan.tempo_bpm}{m.studio_tempo()}: {plan.tempo_bpm} BPM{/if}
          {#if plan.tempo_bpm && plan.instrumental}
            ·
          {/if}
          {#if plan.instrumental}{m.studio_instrumental()}{/if}
        </p>
      {/if}
      {#if plan.global_style?.tags?.length}
        <div class="mt-3 flex flex-wrap gap-2" aria-label={m.studio_export_style()}>
          {#each plan.global_style.tags as tag, index (index)}
            <span class="rounded-full bg-surface px-2 py-1 text-sm">{tag}</span>
          {/each}
        </div>
      {/if}
      {#if plan.global_style?.avoid?.length}
        <div class="mt-3" aria-label={m.studio_exclude_label()}>
          <p class="mb-2 text-sm font-medium">{m.studio_exclude_label()}</p>
          <div class="flex flex-wrap gap-2">
            {#each plan.global_style.avoid as tag, index (`avoid-${index}`)}
              <span class="rounded-full bg-surface px-2 py-1 text-sm">{tag}</span>
            {/each}
          </div>
        </div>
      {/if}
      <SunoOptionsSummary
        options={optionsFromPlan(plan.suno)}
        heading={m.suno_options_heading()}
      />
      {#if plan.idea}
        <div class="mt-4 rounded-lg bg-surface p-3 text-sm text-text-muted">
          <strong>{m.studio_not_sent_to_suno()} · {m.studio_idea()}</strong>
          <p class="mt-1 whitespace-pre-wrap">{plan.idea}</p>
        </div>
      {/if}
      {#each sections as section (section.id)}
        <article class="mt-6">
          <h3 class="font-semibold">{sectionDisplayName(section, sections)}</h3>
          <div class="mt-2 flex flex-wrap gap-2">
            {#each section.delivery ?? [] as tag, index (`delivery-${index}`)}
              <span class="rounded-full bg-surface px-2 py-1 text-xs">{tag}</span>
            {/each}
            {#each section.style?.tags ?? [] as tag, index (`style-${index}`)}
              <span class="rounded-full bg-surface px-2 py-1 text-xs">{tag}</span>
            {/each}
            {#if section.instrumental}
              <span class="rounded-full border border-border px-2 py-1 text-xs"
                >{m.studio_instrumental()}</span
              >
            {/if}
          </div>
          {#if section.notes}
            <div class="mt-3 text-sm text-text-muted">
              <strong>{m.studio_not_sent_to_suno()} · {m.studio_section_notes()}</strong>
              <p class="mt-1 whitespace-pre-wrap">{section.notes}</p>
            </div>
          {/if}
        </article>
      {/each}
      {#if !sections.length}<p class="mt-3 text-text-muted">{emptyPlan}</p>{/if}
    </section>

    {#if lyrics !== null || emptyLyrics !== ''}
      <section aria-labelledby={`document-lyrics-heading-${id}`}>
        <h2 id={`document-lyrics-heading-${id}`} class="font-display text-xl font-semibold">
          {m.studio_import_lyrics()}
        </h2>
        {#if lyrics}
          {#each sections as section (section.id)}
            {@const lines = linesBySection.get(section.id) ?? []}
            {@const instrumental = section.instrumental || section.kind === 'instrumental'}
            <article class="mt-5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-semibold">{sectionDisplayName(section, sections)}</h3>
                {#if selection && !instrumental}
                  <button
                    type="button"
                    class="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface-hover"
                    aria-pressed={selection.sections.has(section.id)}
                    onclick={() => selection?.toggleSection(section.id)}
                  >
                    {m.studio_revise_whole_section()}
                  </button>
                {/if}
              </div>
              {#if instrumental}
                <span class="rounded-full border border-border px-2 py-1 text-xs"
                  >{m.studio_instrumental()}</span
                >
              {:else}
                {#each lines as line, lineIndex (`${section.id}-${lineIndex}`)}
                  {@const selected = selection?.lines.get(section.id)?.has(lineIndex) ?? false}
                  {@const notes = lineNotes?.get(section.id)?.get(lineIndex) ?? []}
                  {#if selection}
                    <button
                      type="button"
                      class="mt-2 w-full rounded-lg border border-transparent px-2 py-1 text-left hover:border-border hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
                      aria-label={m.studio_revise_select_line({ line: String(lineIndex + 1) })}
                      aria-pressed={selected}
                      disabled={selection.sections.has(section.id)}
                      onclick={() => selection?.toggleLine(section.id, lineIndex)}
                    >
                      <span class="whitespace-pre-wrap">{line.text}</span>
                      {#each line.delivery ?? [] as tag, index (`${section.id}-${lineIndex}-${index}`)}
                        <span class="ml-2 rounded-full bg-surface px-2 py-1 text-xs">{tag}</span>
                      {/each}
                    </button>
                  {:else}
                    <p class="mt-2 whitespace-pre-wrap">
                      {line.text}
                      {#each line.delivery ?? [] as tag, index (`${section.id}-${lineIndex}-${index}`)}
                        <span class="ml-2 rounded-full bg-surface px-2 py-1 text-xs">{tag}</span>
                      {/each}
                    </p>
                  {/if}
                  {#if notes.length}
                    <ul
                      class="mt-1 space-y-1 text-xs text-warning"
                      aria-label={m.studio_run_warnings()}
                    >
                      {#each notes as note, index (`${section.id}-${lineIndex}-note-${index}`)}
                        <li>{note}</li>
                      {/each}
                    </ul>
                  {/if}
                {/each}
              {/if}
            </article>
          {/each}
          {#if !sections.length}<p class="mt-3 text-text-muted">{emptyLyrics}</p>{/if}
        {:else}
          {#if emptyLyrics}<p class="mt-3 text-text-muted">{emptyLyrics}</p>{/if}
        {/if}
      </section>
    {/if}
  </div>
{/if}
