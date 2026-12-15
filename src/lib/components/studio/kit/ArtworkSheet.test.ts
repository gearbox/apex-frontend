import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeLibraryAssetItem } from '../../../../mocks/factories/library';
import { makeStandardImageMedia } from '../../../../mocks/factories/media';
import { makeTrack } from '../../../../mocks/factories/studio';
const mocks = vi.hoisted(() => ({ uploadMedia: vi.fn(), fetchOriginalBlob: vi.fn() }));
vi.mock('$lib/api/upload', () => ({ uploadMedia: mocks.uploadMedia }));
vi.mock('$lib/media/save/fetchOriginal', () => ({ fetchOriginalBlob: mocks.fetchOriginalBlob }));
import ArtworkSheet from './ArtworkSheet.svelte';

type LibraryAsset = components['schemas']['LibraryAssetItem'];
let observerCallback: IntersectionObserverCallback | undefined;
class TestIntersectionObserver {
  constructor(callback: IntersectionObserverCallback) {
    observerCallback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  root = null;
  rootMargin = '';
  thresholds = [];
}

function image(
  ref: string,
  width: number | null,
  height: number | null,
  contentType = 'image/jpeg',
): LibraryAsset {
  return makeLibraryAssetItem({
    asset_ref: ref,
    source: 'upload',
    original_filename: `${ref}.jpg`,
    display_filename: `${ref}.jpg`,
    job_id: null,
    media: makeStandardImageMedia(ref.replace(':', '_'), {
      original: {
        url: `/v1/content/uploads/${ref.replace(':', '_')}`,
        width,
        height,
        content_type: contentType,
        size_bytes: 80_000,
      },
      asset_ref: ref,
    }),
  });
}

function renderSheet(onclose = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: ArtworkSheet as Component<object>,
      componentProps: {
        owner: { kind: 'track', projectId: 'p', trackId: 't1' },
        title: 'Song',
        onclose,
      },
      client,
    },
  });
  return { ...view, client, onclose };
}

function stubCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillStyle: '',
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mocks.uploadMedia.mockReset();
  mocks.fetchOriginalBlob.mockReset();
  observerCallback = undefined;
});

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', TestIntersectionObserver);
});

describe('ArtworkSheet', () => {
  it('uses eligible library images directly and disables too-small or unknown tiles', async () => {
    const items = [
      image('upload:good', 1000, 1000),
      image('upload:small', 799, 799),
      image('upload:unknown', null, null),
    ];
    let requestBody: unknown;
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items, limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, onclose } = renderSheet();
    expect(await screen.findByRole('button', { name: 'Use' })).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: 'This image is smaller than 800 pixels on an edge.' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Image dimensions are unavailable. Choose another image.' })
        .hasAttribute('disabled'),
    ).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Use' }));
    await waitFor(() => expect(requestBody).toEqual({ asset: 'upload:good' }));
    expect(onclose).toHaveBeenCalledOnce();
    client.clear();
  });

  it('uploads the unchanged square device File when its full selection is kept', async () => {
    stubCanvas();
    const bitmap = { width: 1200, height: 1200, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    const deviceFile = new File(['original image bytes'], 'cover.jpg', { type: 'image/jpeg' });
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:device' } });
    let requestBody: unknown;
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    const input = screen.getByLabelText('Choose an image');
    await fireEvent.change(input, { target: { files: [deviceFile] } });
    await screen.findByRole('application');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia).toHaveBeenCalledOnce();
    expect(mocks.uploadMedia.mock.calls[0][0]).toBe(deviceFile);
    expect(requestBody).toEqual({ asset: 'upload:device' });
    client.clear();
  });

  it('fetches the original library image for crop and guards closing with a crop', async () => {
    stubCanvas();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1200, height: 1000, close: vi.fn() }),
    );
    const originalBlob = new Blob(['original'], { type: 'image/webp' });
    mocks.fetchOriginalBlob.mockResolvedValue(originalBlob);
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:wide', 1200, 1000, 'image/webp')],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Crop' }));
    await screen.findByRole('application');
    expect(mocks.fetchOriginalBlob).toHaveBeenCalledWith(
      expect.objectContaining({
        original: expect.objectContaining({ url: '/v1/content/uploads/upload_wide' }),
      }),
      expect.any(AbortSignal),
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard artwork changes?' });
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    expect(onclose).toHaveBeenCalledOnce();
    client.clear();
  });

  it('keeps loaded tiles after a next-page error and offers retry', async () => {
    server.use(
      http.get(`${BASE}/v1/library`, ({ request }) => {
        const url = new URL(request.url);
        return url.searchParams.has('cursor')
          ? HttpResponse.json(
              { error: 'server_error', message: 'failed', status_code: 500 },
              { status: 500 },
            )
          : HttpResponse.json({
              items: [image('upload:one', 1000, 1000)],
              limit: 1,
              has_more: true,
              next_cursor: 'next',
            });
      }),
    );
    const { client } = renderSheet();
    expect(await screen.findByText('upload:one.jpg')).toBeTruthy();
    observerCallback?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('upload:one.jpg')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    client.clear();
  });
});
