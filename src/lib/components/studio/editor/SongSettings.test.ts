import { afterEach, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { newDraft } from '$lib/studio/songDraft';
import * as m from '$paraglide/messages';
import SongSettings from './SongSettings.svelte';

afterEach(cleanup);

it('opens the Suno options disclosure for a plan with options and edits the draft', async () => {
  const draft = newDraft('blank', 'Song', 'en', () => 'section');
  draft.suno.model = 'v6-wild';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: {
      component: SongSettings as Component<object>,
      componentProps: { draft, issues: [], lyricsCount: 0 },
      client,
    },
  });

  const disclosure = screen.getByText(m.suno_options_heading()).closest('details');
  expect(disclosure?.open).toBe(true);
  await fireEvent.input(screen.getByRole('textbox', { name: m.suno_options_model() }), {
    target: { value: 'v6.2' },
  });
  expect(draft.suno.model).toBe('v6.2');
  client.clear();
});
