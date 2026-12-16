import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import type { BeforeNavigate } from '@sveltejs/kit';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeTrack } from '../../../../mocks/factories/studio';
import { appIsDirty } from '$lib/services/appDirty';
const navigation = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$app/navigation', () => navigation);
import ReleaseTextSheet from './ReleaseTextSheet.svelte';

function navigate(type: 'popstate' | 'leave' = 'popstate') {
  const target = { url: new URL('https://example.test/previous') };
  const request = {
    from: target,
    to: type === 'leave' ? null : target,
    type,
    delta: -1,
    willUnload: type === 'leave',
    complete: Promise.resolve(),
    cancel: vi.fn(),
  } as unknown as BeforeNavigate;
  const guard = navigation.beforeNavigate.mock.calls.at(-1)?.[0] as
    ((value: BeforeNavigate) => void) | undefined;
  guard?.(request);
  return request;
}

function show() {
  const onclose = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: ReleaseTextSheet as Component<object>,
      componentProps: {
        projectId: 'p',
        trackId: 't1',
        caption: 'Old',
        story: 'Old story',
        onclose,
      },
      client,
    },
  });
  return { ...view, client, onclose };
}

afterEach(() => {
  cleanup();
  navigation.beforeNavigate.mockReset();
  navigation.goto.mockReset();
  expect(get(appIsDirty)).toBe(false);
});

describe('ReleaseTextSheet', () => {
  it('renders the initial fields on the first render', () => {
    const { client } = show();
    expect((screen.getByLabelText('Caption') as HTMLInputElement).value).toBe('Old');
    expect((screen.getByLabelText('Story') as HTMLTextAreaElement).value).toBe('Old story');
    expect(screen.getByLabelText('Caption').getAttribute('maxlength')).toBe('560');
    client.clear();
  });

  it('submits the values from the moment of saving and leaves later typing as a draft', async () => {
    let releaseFirst!: () => void;
    let startFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => (releaseFirst = resolve));
    const firstStarted = new Promise<void>((resolve) => (startFirst = resolve));
    const bodies: unknown[] = [];
    server.use(
      http.patch(`${BASE}/v1/studio/tracks/t1`, async ({ request }) => {
        const body = (await request.json()) as { caption: string | null; story: string | null };
        bodies.push(body);
        if (bodies.length === 1) {
          startFirst();
          await firstGate;
        }
        return HttpResponse.json(
          makeTrack({
            id: 't1',
            library_project_id: 'p',
            caption: bodies.length === 1 ? 'Canonical caption' : body.caption,
            story: bodies.length === 1 ? 'Canonical story' : body.story,
          }),
        );
      }),
    );
    const { client, onclose, unmount } = show();
    const caption = screen.getByLabelText('Caption');
    const story = screen.getByLabelText('Story');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    await waitFor(() => expect(save.disabled).toBe(true));
    await fireEvent.input(caption, { target: { value: '  First  line second  ' } });
    await fireEvent.input(story, { target: { value: 'New story' } });
    await fireEvent.click(save);
    await firstStarted;
    await fireEvent.input(caption, { target: { value: 'Typed while saving' } });
    releaseFirst();
    await waitFor(() =>
      expect(bodies).toEqual([{ caption: 'First line second', story: 'New story' }]),
    );
    expect(onclose).not.toHaveBeenCalled();
    await fireEvent.click(save);
    await waitFor(() =>
      expect(bodies).toEqual([
        { caption: 'First line second', story: 'New story' },
        { caption: 'Typed while saving', story: 'New story' },
      ]),
    );
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    unmount();
    client.clear();
  });

  it('Back with unsaved changes asks before leaving', async () => {
    const historyGo = vi.spyOn(history, 'go').mockImplementation(() => {});
    const { client, unmount } = show();
    await fireEvent.input(screen.getByLabelText('Caption'), { target: { value: 'Draft' } });
    expect(get(appIsDirty)).toBe(true);
    const firstBack = navigate();
    expect(firstBack.cancel).toHaveBeenCalledOnce();
    const dialog = await screen.findByRole('dialog', { name: 'Discard release text changes?' });
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Discard release text changes?' })).toBeNull();
    const nextBack = navigate();
    expect(nextBack.cancel).toHaveBeenCalledOnce();
    const discardDialog = await screen.findByRole('dialog', {
      name: 'Discard release text changes?',
    });
    await fireEvent.click(within(discardDialog).getByRole('button', { name: 'Discard changes' }));
    expect(historyGo).toHaveBeenCalledWith(-1);
    unmount();
    await waitFor(() => expect(get(appIsDirty)).toBe(false));
    historyGo.mockRestore();
    client.clear();
  });

  it('Save is disabled with no change', async () => {
    const { client } = show();
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(
        true,
      ),
    );
    client.clear();
  });

  it('server issues on caption and story render under their fields', async () => {
    server.use(
      http.patch(`${BASE}/v1/studio/tracks/t1`, () =>
        HttpResponse.json(
          {
            error: 'document_invalid',
            message: 'invalid texts',
            status_code: 422,
            detail: {
              issues: [
                { path: 'caption', code: 'too_long_after_normalization' },
                { path: 'story', code: 'invalid_character' },
              ],
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { client } = show();
    await fireEvent.input(screen.getByLabelText('Caption'), { target: { value: 'New caption' } });
    await fireEvent.input(screen.getByLabelText('Story'), { target: { value: 'New story' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('This value is longer than allowed.')).toBeTruthy();
    expect(await screen.findByText('Remove unsupported control characters.')).toBeTruthy();
    expect(screen.getByLabelText('Caption').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Story').getAttribute('aria-invalid')).toBe('true');
    client.clear();
  });

  it('Esc with changes asks to discard', async () => {
    const { client, unmount } = show();
    await fireEvent.input(screen.getByLabelText('Caption'), { target: { value: 'Draft' } });
    await fireEvent.keyDown(screen.getByRole('dialog', { name: 'Edit release texts' }), {
      key: 'Escape',
    });
    expect(
      await screen.findByRole('dialog', { name: 'Discard release text changes?' }),
    ).toBeTruthy();
    unmount();
    client.clear();
  });
});
