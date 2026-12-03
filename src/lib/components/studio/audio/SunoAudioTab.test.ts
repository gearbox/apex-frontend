import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL } from '../../../../mocks/config';
import { setSunoMockState } from '../../../../mocks/handlers/integrations';
import { makeTrackDetail } from '../../../../mocks/factories/studio';
import { SunoDownloadFlow } from '$lib/studio/sunoDownloadFlow.svelte';
import SunoAudioTab from './SunoAudioTab.svelte';

afterEach(cleanup);
function mount(connection: 'active' | 'not_connected', extra: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onimport = vi.fn();
  const view = render(QueryHarness, {
    props: {
      component: SunoAudioTab as Component<object>,
      client,
      componentProps: {
        projectId: 'project-a',
        trackId: 'track-a',
        track: makeTrackDetail(),
        connection,
        flow: new SunoDownloadFlow(),
        connectBlocked: () => false,
        onimport,
        onconfirmcredit: vi.fn(),
        onretry: vi.fn(),
        ...extra,
      },
    },
  });
  return { ...view, client, onimport };
}

describe('SunoAudioTab', () => {
  it('next-page error keeps songs visible and offers retry', async () => {
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/integrations/suno/songs`, ({ request }) => {
        if (new URL(request.url).searchParams.has('cursor'))
          return HttpResponse.json(
            { error: 'suno_unavailable', message: '', status_code: 503 },
            { status: 503 },
          );
        return HttpResponse.json({
          items: [
            {
              id: 'song',
              title: 'Still visible',
              duration_ms: 1000,
              created_at: '2026-01-01T00:00:00Z',
              has_lyrics: true,
              image_url: null,
            },
          ],
          next_cursor: 'next',
        });
      }),
    );
    const { client } = mount('active');
    await screen.findByText('Still visible');
    await fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText('Still visible')).toBeTruthy();
    client.clear();
  });
  it('import snapshot ignores later input changes', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const { client, onimport } = mount('active');
    await fireEvent.click(await screen.findByText('Suno song 1'));
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const submitted = onimport.mock.calls[0][0];
    await fireEvent.click(screen.getByRole('radio', { name: /Audio only/ }));
    expect(submitted.documents).toBe('import');
    expect(submitted.timing).toBe(true);
    client.clear();
  });
  it('invalid_cursor restarts the list from the first page', async () => {
    let firstPageReads = 0;
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/integrations/suno/songs`, ({ request }) => {
        if (new URL(request.url).searchParams.has('cursor'))
          return HttpResponse.json(
            { error: 'invalid_cursor', message: 'Invalid cursor', status_code: 400 },
            { status: 400 },
          );
        firstPageReads++;
        return HttpResponse.json({
          items: [
            {
              id: 'song',
              title: 'First page',
              duration_ms: 1000,
              created_at: '2026-01-01T00:00:00Z',
              has_lyrics: true,
              image_url: null,
            },
          ],
          next_cursor: 'stale',
        });
      }),
    );
    const { client } = mount('active');
    await screen.findByText('First page');
    await fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(firstPageReads).toBeGreaterThan(1));
    expect(screen.getByText('First page')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    client.clear();
  });
  it('renders covers without referrers and falls back after an image error', async () => {
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/integrations/suno/songs`, () =>
        HttpResponse.json({
          items: [
            {
              id: 'song',
              title: 'With cover',
              duration_ms: 1000,
              created_at: '2026-01-01T00:00:00Z',
              has_lyrics: true,
              image_url: 'https://images.example/cover.png',
            },
          ],
          next_cursor: null,
        }),
      ),
    );
    const { client, container } = mount('active');
    await screen.findByText('With cover');
    const cover = container.querySelector('img')!;
    expect(cover.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(cover.getAttribute('loading')).toBe('lazy');
    await fireEvent.error(cover);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).toBeTruthy();
    client.clear();
  });
  it('disables generating songs and offers audio only for a song without lyrics', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: null,
      can_generate: false,
    });
    const { client, onimport } = mount('active');
    expect(
      ((await screen.findByRole('button', { name: /Suno song 3/ })) as HTMLButtonElement).disabled,
    ).toBe(true);
    await fireEvent.click(screen.getByText('Suno song 2').closest('button')!);
    const importRadio = screen.getByRole('radio', {
      name: /Bring its lyrics and style/,
    }) as HTMLInputElement;
    const audioOnly = screen.getByRole('radio', { name: /Audio only/ }) as HTMLInputElement;
    expect(importRadio.disabled).toBe(true);
    expect(audioOnly.checked).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(onimport).toHaveBeenCalledWith(
      expect.objectContaining({ documents: 'none', timing: false }),
    );
    client.clear();
  });
  it('connect asks before leaving', async () => {
    const { client } = mount('not_connected', { connectBlocked: () => true });
    await fireEvent.click(screen.getByRole('button', { name: 'Connect Suno' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('Leave to connect Suno?');
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    client.clear();
  });
});
