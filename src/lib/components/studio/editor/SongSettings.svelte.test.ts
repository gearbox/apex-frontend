import { afterEach, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { newDraft } from '$lib/studio/songDraft';
import type { DraftIssue } from '$lib/studio/songValidation';
import * as m from '$paraglide/messages';
import SongSettings from './SongSettings.svelte';

afterEach(cleanup);

function mount(draft: ReturnType<typeof newDraft>, issues: DraftIssue[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: {
      component: SongSettings as Component<object>,
      componentProps: { draft, issues, lyricsCount: 0 },
      client,
    },
  });
  return client;
}

function sunoDisclosure(): HTMLDetailsElement {
  return screen.getByText(m.suno_options_heading()).closest('details') as HTMLDetailsElement;
}

it('starts closed for an empty draft', () => {
  const draft = $state(newDraft('blank', 'Song', 'en', () => 'section'));
  const client = mount(draft);
  expect(sunoDisclosure().open).toBe(false);
  client.clear();
});

it('keeps the disclosure open when the last option is cleared', async () => {
  const draft = $state(newDraft('blank', 'Song', 'en', () => 'section'));
  draft.suno.model = 'v6-wild';
  const client = mount(draft);
  const disclosure = sunoDisclosure();
  expect(disclosure.open).toBe(true);

  await fireEvent.input(screen.getByRole('textbox', { name: m.suno_options_model() }), {
    target: { value: '' },
  });
  expect(draft.suno.model).toBeNull();
  expect(disclosure.open).toBe(true);
  client.clear();
});

it('opens the disclosure when a Suno issue arrives', () => {
  const draft = $state(newDraft('blank', 'Song', 'en', () => 'section'));
  const client = mount(draft, [
    {
      target: { kind: 'song', field: 'suno' },
      code: 'invalid_suno_model',
      path: 'suno.model',
    },
  ]);
  expect(sunoDisclosure().open).toBe(true);
  client.clear();
});
