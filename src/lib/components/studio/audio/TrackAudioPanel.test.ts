import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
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
import type { TrackRelease } from '$lib/queries/studioReleases';
import { studioKeys } from '$lib/queries/studio';
import { clearToasts, toasts } from '$lib/stores/toasts';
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
    label: null,
    timeline_count: timelineCount,
    plan_version_id: timelineCount ? 'plan-old' : null,
    asset: makeAudioMediaObject(id),
  });
}

function renderPanel(
  items: ReturnType<typeof row>[],
  options: {
    current?: boolean;
    atLimit?: boolean;
    suno?: boolean;
    releases?: TrackRelease[];
  } = {},
) {
  const list = options.atLimit
    ? Array.from({ length: 20 }, (_, index) => row(`row-${index}`, index + 1, false))
    : items;
  server.use(
    http.get(`${MOCK_BASE_URL}/v1/studio/tracks/track-a/audio`, () =>
      HttpResponse.json({ items: list, limit: 30, has_more: false, next_cursor: null }),
    ),
    http.get(`${MOCK_BASE_URL}/v1/studio/tracks/track-a/releases`, () =>
      HttpResponse.json({ items: options.releases ?? [] }),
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
      componentProps: {
        projectId: 'project-a',
        trackId: 'track-a',
        track,
        onadd: () => {},
        sunoState: options.suno ? 'active' : 'off',
      },
      client,
    },
  });
  return { ...result, client };
}

async function expandRows(count: number) {
  const button = screen.getByRole('button', { name: m.studio_audio_all_versions({ count }) });
  if (button.getAttribute('aria-expanded') !== 'true') await fireEvent.click(button);
}

describe('TrackAudioPanel', () => {
  it.each([
    ['suno', 'lyrics', 0, true, true],
    ['suno', null, 0, true, false],
    ['suno', 'lyrics', 1, true, true],
    ['suno', 'lyrics', 0, false, false],
    ['upload', 'lyrics', 0, true, false],
  ] as const)(
    'shows Fetch timing only for eligible audio: %s, %s, %i, enabled %s',
    async (origin, lyricsId, timelines, enabled, expected) => {
      const audio = makeTrackAudio({
        id: 'audio-timing',
        track_id: 'track-a',
        origin,
        external: origin === 'suno' ? { provider: 'suno', ref: 'song' } : null,
        plan_version_id: 'plan',
        lyrics_version_id: lyricsId,
        timeline_count: timelines,
      });
      const { client } = renderPanel([audio], { suno: enabled });
      await screen.findByText('All versions (1)');
      await fireEvent.click(
        document.querySelector('#track-audio-row-audio-timing [data-audio-menu]')!,
      );
      if (expected)
        expect(await screen.findByRole('menuitem', { name: 'Fetch timing' })).toBeTruthy();
      else expect(screen.queryByRole('menuitem', { name: 'Fetch timing' })).toBeNull();
      client.clear();
    },
  );
  it('shows Suno links and a Review timing entry on imported audio', async () => {
    const imported = makeTrackAudio({
      id: 'audio-suno',
      track_id: 'track-a',
      origin: 'suno',
      external: { provider: 'suno', ref: 'song/a' },
      timeline_count: 1,
      current_timeline_id: null,
    });
    const { client } = renderPanel([imported], { suno: true });
    const review = await screen.findByRole('link', { name: m.studio_timeline_review_timing() });
    expect(review.getAttribute('href')).toBe(
      '/projects/project-a/tracks/track-a/audio/audio-suno/timeline',
    );
    const link = screen.getByRole('link', { name: /Open in Suno/ });
    expect(link.getAttribute('href')).toBe('https://suno.com/song/song%2Fa');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    client.clear();
  });
  it('offers Timeline for versions with timelines and shows current completeness', async () => {
    const timed = makeTrackAudio({
      id: 'audio-timed',
      track_id: 'track-a',
      version_number: 2,
      is_current: true,
      timeline_count: 1,
      current_timeline_id: 'timeline-a',
      timeline_complete: false,
    });
    const { client } = renderPanel([timed], { current: true });
    await screen.findByText(m.studio_audio_partly_timed());
    await screen.findByRole('button', { name: m.studio_audio_all_versions({ count: 1 }) });
    await expandRows(1);
    await fireEvent.click(
      document.querySelector('#track-audio-row-audio-timed [data-audio-menu]')!,
    );
    expect(screen.getByRole('menuitem', { name: m.studio_timeline_title() })).toBeTruthy();
    client.clear();
  });
  it('always offers Timeline and explains when the audio has no linked plan', async () => {
    const audio = row('audio-no-plan', 1, true);
    const { client } = renderPanel([audio], { current: true });
    await screen.findByRole('button', { name: m.studio_audio_all_versions({ count: 1 }) });
    await expandRows(1);
    await fireEvent.click(
      document.querySelector('#track-audio-row-audio-no-plan [data-audio-menu]')!,
    );
    const timeline = screen.getByRole('menuitem', { name: m.studio_timeline_title() });
    expect(timeline.getAttribute('aria-disabled')).toBe('true');
    expect(timeline.textContent).toContain(m.studio_timeline_needs_plan());
    client.clear();
  });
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

  it('disabled links explain why when a version has timelines', async () => {
    const current = row('audio-current', 2, true);
    const older = row('audio-old', 1, false, 2);
    const { client } = renderPanel([current, older], { current: true });
    await screen.findByText(m.studio_audio_count({ count: 2, limit: 20 }));
    await expandRows(2);
    await waitFor(() => expect(document.getElementById('track-audio-row-audio-old')).toBeTruthy());
    const audioRow = document.getElementById('track-audio-row-audio-old')!;
    await fireEvent.click(audioRow.querySelector('[data-audio-menu]')!);
    const link = screen.getByRole('menuitem', { name: m.studio_audio_link_current() });
    expect(link.getAttribute('aria-disabled')).toBe('true');
    const linkDescription = link.getAttribute('aria-describedby');
    expect(document.getElementById(linkDescription!)?.textContent).toBe(
      m.studio_audio_links_frozen(),
    );
    const unlink = screen.getByRole('menuitem', { name: m.studio_audio_unlink() });
    expect(unlink.getAttribute('aria-disabled')).toBe('true');
    const deleteButton = screen.getByRole('menuitem', { name: m.studio_audio_delete() });
    expect(deleteButton.getAttribute('aria-disabled')).toBeNull();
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
    await expandRows(1);
    await waitFor(() =>
      expect(document.getElementById('track-audio-row-audio-current')).toBeTruthy(),
    );
    await fireEvent.click(
      document.querySelector('#track-audio-row-audio-current [data-audio-menu]')!,
    );
    const rowElement = document.getElementById('track-audio-row-audio-current')!;
    const deleteItem = screen.getByRole('menuitem', { name: m.studio_audio_delete() });
    expect(deleteItem.getAttribute('aria-disabled')).toBe('true');
    const descriptionId = deleteItem.getAttribute('aria-describedby');
    expect(document.getElementById(descriptionId!)?.textContent).toBe(
      m.studio_audio_delete_current(),
    );
    expect(rowElement.contains(deleteItem)).toBe(true);
    client.clear();
  });

  it('row menu is not inside a clipping ancestor', async () => {
    const { client } = renderPanel([row('audio-a', 1, false)]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    const trigger = document.querySelector('#track-audio-row-audio-a [data-audio-menu]')!;
    await fireEvent.click(trigger);
    const menuItem = await screen.findByRole('menuitem', { name: m.studio_audio_delete() });
    const clippingAncestors: string[] = [];
    let element: HTMLElement | null = menuItem.parentElement;
    while (element) {
      if (element.classList.contains('overflow-hidden')) clippingAncestors.push(element.className);
      element = element.parentElement;
    }
    expect(clippingAncestors).toEqual([]);
    client.clear();
  });

  it('choosing a menu action closes the menu', async () => {
    const { client } = renderPanel([row('audio-a', 1, false)]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    await fireEvent.click(document.querySelector('#track-audio-row-audio-a [data-audio-menu]')!);

    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_rename() }));

    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
    client.clear();
  });

  it('Escape closes the row menu and returns focus to its trigger', async () => {
    const { client } = renderPanel([row('audio-a', 1, false)]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    const trigger = document.querySelector<HTMLElement>(
      '#track-audio-row-audio-a [data-audio-menu]',
    )!;
    await fireEvent.click(trigger);
    await screen.findByRole('menu');

    await fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
    client.clear();
  });

  it("opening a second row's menu closes the first", async () => {
    const { client } = renderPanel([row('audio-a', 1, false), row('audio-b', 2, false)]);
    await screen.findByText(m.studio_audio_count({ count: 2, limit: 20 }));
    await expandRows(2);
    const first = document.querySelector<HTMLElement>(
      '#track-audio-row-audio-a [data-audio-menu]',
    )!;
    const second = document.querySelector<HTMLElement>(
      '#track-audio-row-audio-b [data-audio-menu]',
    )!;

    await fireEvent.click(first);
    await screen.findByRole('menu');
    await fireEvent.click(second);

    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(second.getAttribute('aria-expanded')).toBe('true');
    client.clear();
  });

  it('an unlabeled row names its version once', async () => {
    const { client } = renderPanel([row('audio-a', 3, false)]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    const text = document.getElementById('track-audio-row-audio-a')!.textContent ?? '';
    expect(text.split('v3')).toHaveLength(2);
    expect(text).not.toContain(m.studio_audio_version({ number: '3' }));
    client.clear();
  });

  it('a labelled row shows v{N} and the label', async () => {
    const { client } = renderPanel([{ ...row('audio-a', 3, false), label: 'Final take' }]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    const text = document.getElementById('track-audio-row-audio-a')!.textContent ?? '';
    expect(text).toContain('v3');
    expect(text).toContain('Final take');
    expect(text).not.toContain(m.studio_audio_version({ number: '3' }));
    client.clear();
  });

  it('an unlabeled current card names its version once', async () => {
    const current = row('audio-current', 3, true);
    const { client } = renderPanel([current], { current: true });
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    const text = document.querySelector('article')!.textContent ?? '';
    expect(text.split('v3')).toHaveLength(2);
    expect(text).not.toContain(m.studio_audio_version({ number: '3' }));
    client.clear();
  });

  it('a labelled current card shows v{N} and the label', async () => {
    const current = { ...row('audio-current', 3, true), label: 'Main vocal' };
    const { client } = renderPanel([current], { current: true });
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    const text = document.querySelector('article')!.textContent ?? '';
    expect(text).toContain('v3');
    expect(text).toContain('Main vocal');
    expect(text).not.toContain(m.studio_audio_version({ number: '3' }));
    client.clear();
  });

  it('a server label issue is shown inside the rename dialog', async () => {
    const audio = row('audio-old', 1, false);
    server.use(
      http.patch(`${MOCK_BASE_URL}/v1/studio/audio/audio-old`, () =>
        HttpResponse.json(
          {
            error: 'document_invalid',
            message: 'Invalid label',
            status_code: 422,
            detail: { issues: [{ path: 'label', code: 'reserved_characters' }] },
          },
          { status: 422 },
        ),
      ),
    );
    const { client } = renderPanel([audio]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    await fireEvent.click(document.querySelector('#track-audio-row-audio-old [data-audio-menu]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_rename() }));
    const dialog = screen.getByRole('dialog', { name: m.studio_audio_rename() });
    await fireEvent.input(screen.getByLabelText(m.studio_audio_label()), {
      target: { value: 'Valid label' },
    });
    await fireEvent.click(within(dialog).getByRole('button', { name: m.common_save() }));

    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toContain(
        m.studio_issue_reserved_characters(),
      ),
    );
    expect(screen.getByLabelText(m.studio_audio_label()).getAttribute('aria-invalid')).toBe('true');
    client.clear();
  });

  it('typing clears the server issue', async () => {
    const audio = row('audio-old', 1, false);
    server.use(
      http.patch(`${MOCK_BASE_URL}/v1/studio/audio/audio-old`, () =>
        HttpResponse.json(
          {
            error: 'document_invalid',
            message: 'Invalid label',
            status_code: 422,
            detail: { issues: [{ path: 'label', code: 'reserved_characters' }] },
          },
          { status: 422 },
        ),
      ),
    );
    const { client } = renderPanel([audio]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    await fireEvent.click(document.querySelector('#track-audio-row-audio-old [data-audio-menu]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_rename() }));
    const input = screen.getByLabelText(m.studio_audio_label());
    await fireEvent.input(input, { target: { value: 'Valid label' } });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await screen.findByRole('alert');

    await fireEvent.input(input, { target: { value: 'Corrected label' } });

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    client.clear();
  });

  it('rename refuses brackets inline', async () => {
    const audio = row('audio-old', 1, false);
    const patch = vi.fn();
    server.use(
      http.patch(`${MOCK_BASE_URL}/v1/studio/audio/audio-old`, async ({ request }) => {
        patch(await request.json());
        return HttpResponse.json(audio);
      }),
    );
    const { client } = renderPanel([audio]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    await fireEvent.click(document.querySelector('#track-audio-row-audio-old [data-audio-menu]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_rename() }));
    await fireEvent.input(screen.getByLabelText(m.studio_audio_label()), {
      target: { value: 'Take [final]' },
    });

    expect((await screen.findByRole('alert')).textContent).toContain(
      m.studio_issue_reserved_characters(),
    );
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(patch).not.toHaveBeenCalled();
    client.clear();
  });

  it('rename accepts 31 emoji', async () => {
    const audio = row('audio-old', 1, false);
    let sentBody: unknown;
    server.use(
      http.patch(`${MOCK_BASE_URL}/v1/studio/audio/audio-old`, async ({ request }) => {
        sentBody = await request.json();
        return HttpResponse.json({ ...audio, ...(sentBody as object) });
      }),
    );
    const { client } = renderPanel([audio]);
    await screen.findByText(m.studio_audio_count({ count: 1, limit: 20 }));
    await expandRows(1);
    await fireEvent.click(document.querySelector('#track-audio-row-audio-old [data-audio-menu]')!);
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_rename() }));
    const value = '🙂'.repeat(31);
    await fireEvent.input(screen.getByLabelText(m.studio_audio_label()), { target: { value } });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(false);
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    await waitFor(() => expect(sentBody).toEqual({ label: value }));
    client.clear();
  });

  it('shows Released and explains the audio delete error until the release is unlinked', async () => {
    clearToasts();
    const audio = row('audio-released', 1, false);
    const release: TrackRelease = {
      id: 'release-a',
      track_id: 'track-a',
      destination: 'soundcloud',
      label: null,
      url: 'https://soundcloud.com/artist/song',
      released_on: null,
      audio: { id: audio.id, version_number: audio.version_number, label: audio.label },
      external_id: null,
      note: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    let linked = true;
    let deletes = 0;
    server.use(
      http.delete(`${MOCK_BASE_URL}/v1/studio/audio/audio-released`, () => {
        deletes += 1;
        return linked
          ? HttpResponse.json(
              {
                error: 'audio_version_is_released',
                message: 'Audio version is named by a release.',
                status_code: 409,
              },
              { status: 409 },
            )
          : new HttpResponse(null, { status: 204 });
      }),
    );
    const { client } = renderPanel([audio], { releases: [release] });
    await screen.findByText('Released');
    await expandRows(1);
    await fireEvent.click(
      document.querySelector('#track-audio-row-audio-released [data-audio-menu]')!,
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_delete() }));
    await fireEvent.click(
      within(screen.getByRole('dialog', { name: m.studio_audio_delete() })).getByRole('button', {
        name: m.common_delete(),
      }),
    );
    const linkedError = 'This version is linked to a release. Remove the link in Releases first.';
    await waitFor(() =>
      expect(get(toasts).some((toast) => toast.message === linkedError)).toBe(true),
    );
    expect(deletes).toBe(1);
    clearToasts();
    await fireEvent.click(
      within(screen.getByRole('dialog', { name: m.studio_audio_delete() })).getByRole('button', {
        name: m.common_cancel(),
      }),
    );

    linked = false;
    client.setQueryData(studioKeys.releases('track-a'), { items: [] });
    await waitFor(() => expect(screen.queryByText('Released')).toBeNull());
    await fireEvent.click(
      document.querySelector('#track-audio-row-audio-released [data-audio-menu]')!,
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_audio_delete() }));
    await fireEvent.click(
      within(screen.getByRole('dialog', { name: m.studio_audio_delete() })).getByRole('button', {
        name: m.common_delete(),
      }),
    );
    await waitFor(() => expect(deletes).toBe(2));
    expect(get(toasts).some((toast) => toast.message === linkedError)).toBe(false);
    clearToasts();
    client.clear();
  });
});
