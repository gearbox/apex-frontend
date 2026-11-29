import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL } from '../../../../mocks/config';
import {
  makeTrackAudio,
  makeTrackDetail,
  makePlanVersion,
} from '../../../../mocks/factories/studio';
import { makeAudioMediaObject } from '../../../../mocks/factories/media';
import { installMediaElementStubs } from '$lib/media/testing/mediaElementStubs';
import * as m from '$paraglide/messages';
import TrackAudioPanel from './TrackAudioPanel.svelte';

let restoreMediaStubs: () => void;
beforeAll(() => (restoreMediaStubs = installMediaElementStubs()));
afterAll(() => restoreMediaStubs());

function row(id: string, number: number, current: boolean, timelineCount = 0) {
  return makeTrackAudio({
    id,
    track_id: 'track-a',
    version_number: number,
    is_current: current,
    timeline_count: timelineCount,
    plan_version_id: timelineCount ? 'plan-old' : null,
    asset: makeAudioMediaObject(id),
  });
}

function renderPanel(
  items: ReturnType<typeof row>[],
  options: { current?: boolean; atLimit?: boolean } = {},
) {
  const list = options.atLimit
    ? Array.from({ length: 20 }, (_, index) => row(`row-${index}`, index + 1, false))
    : items;
  server.use(
    http.get(`${MOCK_BASE_URL}/v1/studio/tracks/track-a/audio`, () =>
      HttpResponse.json({ items: list, limit: 30, has_more: false, next_cursor: null }),
    ),
  );
  const currentAudio = options.current ? (list.find((item) => item.is_current) ?? null) : null;
  const track = makeTrackDetail({
    id: 'track-a',
    library_project_id: 'project-a',
    current_audio: currentAudio,
    current_audio_version_id: currentAudio?.id ?? null,
    current_plan: makePlanVersion({ id: 'plan-current' }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(QueryHarness, {
    props: {
      component: TrackAudioPanel as Component<object>,
      componentProps: { projectId: 'project-a', trackId: 'track-a', track, onadd: () => {} },
      client,
    },
  });
  return { ...result, client };
}

describe('TrackAudioPanel', () => {
  it('shows the empty state and adds the counted limit to the header', async () => {
    const { client } = renderPanel([]);
    expect(await screen.findByText(m.studio_audio_empty())).toBeTruthy();
    expect(screen.getByText(m.studio_audio_count({ count: 0, limit: 20 }))).toBeTruthy();
    client.clear();
  });

  it('disables Add audio at twenty versions', async () => {
    const { client } = renderPanel([], { atLimit: true });
    await screen.findByText(m.studio_audio_count({ count: 20, limit: 20 }));
    const add = screen.getAllByRole('button', { name: m.studio_audio_add() })[0];
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(add.getAttribute('title')).toBe(m.studio_audio_limit());
    client.clear();
  });

  it('keeps the current row undeletable and freezes links when it has timelines', async () => {
    const current = row('audio-current', 2, true);
    const older = row('audio-old', 1, false, 2);
    const { client } = renderPanel([current, older], { current: true });
    await screen.findByText(m.studio_audio_count({ count: 2, limit: 20 }));
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_audio_all_versions({ count: 2 }) }),
    );
    await waitFor(() => expect(document.getElementById('track-audio-row-audio-old')).toBeTruthy());
    const audioRow = document.getElementById('track-audio-row-audio-old')!;
    await fireEvent.click(audioRow.querySelector('[data-audio-menu]')!);
    const link = within(audioRow).getByRole('button', { name: m.studio_audio_link_current() });
    expect((link as HTMLButtonElement).disabled).toBe(true);
    expect(link.getAttribute('title')).toBe(m.studio_audio_links_frozen());
    const unlink = within(audioRow).getByRole('button', { name: m.studio_audio_unlink() });
    expect((unlink as HTMLButtonElement).disabled).toBe(true);
    const deleteButton = within(audioRow).getByRole('button', { name: m.studio_audio_delete() });
    expect((deleteButton as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(deleteButton);
    expect(screen.getByRole('dialog').textContent).toContain(
      m.studio_audio_delete_timelines({ count: 2 }),
    );
    client.clear();
  });

  it('keeps the current version delete action disabled', async () => {
    const current = row('audio-current', 1, true);
    const { client } = renderPanel([current], { current: true });
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_audio_all_versions({ count: 1 }) }),
    );
    await waitFor(() =>
      expect(document.getElementById('track-audio-row-audio-current')).toBeTruthy(),
    );
    await fireEvent.click(
      document.querySelector('#track-audio-row-audio-current [data-audio-menu]')!,
    );
    const rowElement = document.getElementById('track-audio-row-audio-current')!;
    expect(
      (
        within(rowElement).getByRole('button', {
          name: m.studio_audio_delete(),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    client.clear();
  });
});
