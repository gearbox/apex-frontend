import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import type { BeforeNavigate } from '@sveltejs/kit';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeLibraryAssetItem } from '../../../../mocks/factories/library';
import { makeStandardImageMedia } from '../../../../mocks/factories/media';
import { makeTrack } from '../../../../mocks/factories/studio';
import { libraryKeys } from '$lib/queries/library';
import { clearToasts, toasts } from '$lib/stores/toasts';
const mocks = vi.hoisted(() => ({ uploadMedia: vi.fn(), fetchOriginalBlob: vi.fn() }));
const navigation = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$lib/api/upload', () => ({ uploadMedia: mocks.uploadMedia }));
vi.mock('$lib/media/save/fetchOriginal', () => ({ fetchOriginalBlob: mocks.fetchOriginalBlob }));
vi.mock('$app/navigation', () => navigation);
import ArtworkSheet from './ArtworkSheet.svelte';

type LibraryAsset = components['schemas']['LibraryAssetItem'];
let observerCallback: IntersectionObserverCallback | undefined;
let sentinelVisible = false;
class TestIntersectionObserver {
  private callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    observerCallback = callback;
  }
  observe(target: Element) {
    if (sentinelVisible) {
      this.callback(
        [{ isIntersecting: true, target } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
  }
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
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillStyle: '',
    fillRect: vi.fn(),
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
    callback(new Blob(['jpeg'], { type: 'image/jpeg' }));
  });
  return drawImage;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sentinelVisible = false;
  mocks.uploadMedia.mockReset();
  mocks.fetchOriginalBlob.mockReset();
  navigation.beforeNavigate.mockReset();
  navigation.goto.mockReset();
  observerCallback = undefined;
  clearToasts();
});

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', TestIntersectionObserver);
});

describe('ArtworkSheet', () => {
  it('a superseded device decode is closed and never shown', async () => {
    const bitmapA = { width: 1200, height: 1200, close: vi.fn() };
    const bitmapB = { width: 1000, height: 1000, close: vi.fn() };
    let resolveA!: (value: typeof bitmapA) => void;
    let resolveB!: (value: typeof bitmapB) => void;
    const decodeA = new Promise<typeof bitmapA>((resolve) => (resolveA = resolve));
    const decodeB = new Promise<typeof bitmapB>((resolve) => (resolveB = resolve));
    const decode = vi.fn((file: File) => (file.name === 'a.jpg' ? decodeA : decodeB));
    const drawImage = stubCanvas();
    vi.stubGlobal('createImageBitmap', decode);
    const fileA = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
    const fileB = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:b' } });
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
    await fireEvent.change(input, { target: { files: [fileA] } });
    await fireEvent.change(input, { target: { files: [fileB] } });
    expect(input.hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('status').textContent).toContain('Opening image');

    resolveB(bitmapB);
    await screen.findByRole('application');
    await waitFor(() => expect(drawImage).toHaveBeenCalled());
    resolveA(bitmapA);
    await waitFor(() => expect(bitmapA.close).toHaveBeenCalledOnce());
    expect(drawImage.mock.calls.at(-1)?.[0]).toMatchObject({ width: bitmapB.width });

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia.mock.calls[0]?.[0]).toBe(fileB);
    expect(requestBody).toEqual({ asset: 'upload:b' });
    client.clear();
  });

  it('a superseded decode error does not clear the newer selection', async () => {
    const bitmapB = { width: 1000, height: 1000, close: vi.fn() };
    let rejectA!: (error: Error) => void;
    let resolveB!: (value: typeof bitmapB) => void;
    const decodeA = new Promise<never>((_resolve, reject) => (rejectA = reject));
    const decodeB = new Promise<typeof bitmapB>((resolve) => (resolveB = resolve));
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn((file: File) => (file.name === 'a.jpg' ? decodeA : decodeB)),
    );
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:b' } });
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, () =>
        HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' })),
      ),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    const input = screen.getByLabelText('Choose an image');
    await fireEvent.change(input, {
      target: { files: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] },
    });
    await fireEvent.change(input, {
      target: { files: [new File(['b'], 'b.jpg', { type: 'image/jpeg' })] },
    });
    resolveB(bitmapB);
    await screen.findByRole('application');
    rejectA(new Error('old decode failed'));

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByRole('application')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia.mock.calls[0]?.[0].name).toBe('b.jpg');
    client.clear();
  });

  it('a device choice supersedes a pending library crop, and the reverse', async () => {
    let resolveLibraryFetch!: (value: Blob) => void;
    const libraryFetch = new Promise<Blob>((resolve) => (resolveLibraryFetch = resolve));
    const deviceBitmap = { width: 1000, height: 1000, close: vi.fn() };
    const drawImage = stubCanvas();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(deviceBitmap));
    mocks.fetchOriginalBlob.mockReturnValue(libraryFetch);
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:race-wide', 1200, 1000)],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    const first = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Crop upload:race-wide.jpg' }));
    await waitFor(() => expect(mocks.fetchOriginalBlob).toHaveBeenCalledOnce());
    const librarySignal = mocks.fetchOriginalBlob.mock.calls[0]?.[1] as AbortSignal;
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['device'], 'device.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByRole('application');
    expect(librarySignal.aborted).toBe(true);
    resolveLibraryFetch(new Blob(['library'], { type: 'image/jpeg' }));
    await waitFor(() =>
      expect(drawImage.mock.calls.at(-1)?.[0]).toMatchObject({ width: deviceBitmap.width }),
    );
    first.client.clear();
    first.unmount();

    cleanup();
    type TestBitmap = { width: number; height: number; close: ReturnType<typeof vi.fn> };
    const libraryBitmap: TestBitmap = { width: 1200, height: 1000, close: vi.fn() };
    let resolveDevice!: (value: TestBitmap) => void;
    const pendingDevice = new Promise<TestBitmap>((resolve) => (resolveDevice = resolve));
    const currentDraw = stubCanvas();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn((source: Blob) =>
        source instanceof File ? pendingDevice : Promise.resolve(libraryBitmap),
      ),
    );
    mocks.fetchOriginalBlob.mockResolvedValue(new Blob(['library'], { type: 'image/jpeg' }));
    const second = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['device'], 'device.jpg', { type: 'image/jpeg' })] },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Library' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Crop upload:race-wide.jpg' }));
    await screen.findByRole('application');
    const staleDeviceBitmap: TestBitmap = { width: 1000, height: 1000, close: vi.fn() };
    resolveDevice(staleDeviceBitmap);
    await waitFor(() => expect(staleDeviceBitmap.close).toHaveBeenCalledOnce());
    expect(currentDraw.mock.calls.at(-1)?.[0]).toMatchObject({ width: libraryBitmap.width });
    second.client.clear();
  });

  it('replacing an image closes the previous bitmap', async () => {
    const firstBitmap = { width: 1000, height: 1000, close: vi.fn() };
    const secondBitmap = { width: 1000, height: 1000, close: vi.fn() };
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValueOnce(firstBitmap).mockResolvedValueOnce(secondBitmap),
    );
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
    );
    const { client, unmount } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['first'], 'first.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByRole('application');
    await fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['second'], 'second.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByRole('application');

    expect(firstBitmap.close).toHaveBeenCalledOnce();
    unmount();
    expect(secondBitmap.close).toHaveBeenCalledOnce();
    client.clear();
  });

  it('Save is disabled while encoding, and Discard during encoding uploads nothing', async () => {
    let finishEncode!: BlobCallback;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      finishEncode = callback;
    });
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1200, height: 1000, close: vi.fn() }),
    );
    let putCount = 0;
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:device' } });
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, () => {
        putCount++;
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, unmount } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['source'], 'wide.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByRole('application');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(finishEncode).toBeTypeOf('function'));
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);

    const request = {
      from: { url: new URL('https://example.test/current') },
      to: { url: new URL('https://example.test/previous') },
      type: 'popstate',
      delta: -1,
      willUnload: false,
      complete: Promise.resolve(),
      cancel: vi.fn(),
    } as unknown as BeforeNavigate;
    const guard = navigation.beforeNavigate.mock.calls.at(-1)?.[0] as
      ((value: BeforeNavigate) => void) | undefined;
    guard?.(request);
    const dialog = await screen.findByRole('dialog', { name: 'Discard artwork changes?' });
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    unmount();
    finishEncode(new Blob(['jpeg'], { type: 'image/jpeg' }));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(mocks.uploadMedia).not.toHaveBeenCalled();
    expect(putCount).toBe(0);
    client.clear();
  });

  it('the crop is frozen while saving', async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    let finishEncode!: BlobCallback;
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      finishEncode = callback;
    });
    const bitmap = { width: 1200, height: 1000, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:device' } });
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, () =>
        HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' })),
      ),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['source'], 'cover.png', { type: 'image/png' })] },
    });
    const region = await screen.findByRole('application');
    await fireEvent.keyDown(region, { key: 'ArrowRight', shiftKey: true });
    await waitFor(() => expect(drawImage.mock.calls.at(-1)?.[1]).toBe(200));
    const displayedSourceRect = drawImage.mock.calls.at(-1)?.slice(1, 5);

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(finishEncode).toBeTypeOf('function'));
    expect((screen.getByLabelText('Zoom') as HTMLInputElement).disabled).toBe(true);
    expect(region.getAttribute('aria-disabled')).toBe('true');
    const callCount = drawImage.mock.calls.length;
    await fireEvent.keyDown(region, { key: 'ArrowRight', shiftKey: true });
    expect(drawImage).toHaveBeenCalledTimes(callCount);
    expect(drawImage.mock.calls.at(-1)?.slice(1, 5)).toEqual(displayedSourceRect);

    finishEncode(new Blob(['jpeg'], { type: 'image/jpeg' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia).toHaveBeenCalledOnce();
    expect(mocks.uploadMedia.mock.calls[0]?.[0].name).toBe('artwork-1000x1000.jpg');
    expect(drawImage.mock.calls.at(-1)?.slice(1, 5)).toEqual(displayedSourceRect);
    client.clear();
  });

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
    expect(await screen.findByRole('button', { name: 'Use upload:good.jpg' })).toBeTruthy();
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
    await fireEvent.click(screen.getByRole('button', { name: 'Use upload:good.jpg' }));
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
    await fireEvent.click(await screen.findByRole('button', { name: 'Crop upload:wide.jpg' }));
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

  it('a failed next page waits for Try again', async () => {
    sentinelVisible = true;
    let pageTwoRequests = 0;
    let pageThreeRequests = 0;
    server.use(
      http.get(`${BASE}/v1/library`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (!cursor) {
          return HttpResponse.json({
            items: [image('upload:one', 1000, 1000)],
            limit: 1,
            has_more: true,
            next_cursor: 'page-2',
          });
        }
        if (cursor === 'page-2') {
          pageTwoRequests++;
          if (pageTwoRequests === 1) {
            return HttpResponse.json(
              { error: 'server_error', message: 'failed', status_code: 500 },
              { status: 500 },
            );
          }
          return HttpResponse.json({
            items: [image('upload:two', 1000, 1000)],
            limit: 1,
            has_more: true,
            next_cursor: 'page-3',
          });
        }
        pageThreeRequests++;
        return HttpResponse.json({
          items: [image('upload:three', 1000, 1000)],
          limit: 1,
          has_more: false,
          next_cursor: null,
        });
      }),
    );

    const { client } = renderSheet();
    expect(await screen.findByText('upload:one.jpg')).toBeTruthy();
    expect(await screen.findByRole('alert')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pageTwoRequests).toBe(1);

    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(pageTwoRequests).toBe(2));
    expect(await screen.findByText('upload:two.jpg')).toBeTruthy();
    expect(await screen.findByText('upload:three.jpg')).toBeTruthy();
    expect(pageThreeRequests).toBe(1);
    client.clear();
  });

  it('the sentinel lives inside the grid scroll container', async () => {
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:one', 1000, 1000)],
          limit: 30,
          has_more: true,
          next_cursor: 'next',
        }),
      ),
    );
    const { client, container } = renderSheet();
    await screen.findByText('upload:one.jpg');
    const grid = container.querySelector('[data-testid="library-image-grid"]');
    const sentinel = container.querySelector('[data-testid="infinite-scroll-sentinel"]');
    expect(grid).toBeTruthy();
    expect(sentinel?.closest('.overflow-y-auto')).toBe(grid);
    client.clear();
  });

  it('a failed upload keeps the crop and Save uploads it again', async () => {
    const drawImage = stubCanvas();
    const bitmap = { width: 1200, height: 1000, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    mocks.uploadMedia
      .mockRejectedValueOnce(new Error('network failed'))
      .mockResolvedValueOnce({ media: { asset_ref: 'upload:device' } });
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, () =>
        HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' })),
      ),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['source'], 'cover.png', { type: 'image/png' })] },
    });
    await screen.findByRole('application');
    await waitFor(() => expect(drawImage).toHaveBeenCalled());
    const cropDrawCalls = drawImage.mock.calls.slice();

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('application')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(drawImage.mock.calls.slice(0, cropDrawCalls.length)).toEqual(cropDrawCalls);

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia).toHaveBeenCalledTimes(2);
    client.clear();
  });

  it('an edit attempt during the PUT keeps Try again without a second upload', async () => {
    stubCanvas();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1200, height: 1000, close: vi.fn() }),
    );
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:device' } });
    let putCount = 0;
    let startFirstPut!: () => void;
    let finishFirstPut!: () => void;
    const firstPutStarted = new Promise<void>((resolve) => (startFirstPut = resolve));
    const firstPut = new Promise<void>((resolve) => (finishFirstPut = resolve));
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async () => {
        putCount++;
        if (putCount === 1) {
          startFirstPut();
          await firstPut;
          return HttpResponse.json(
            { error: 'server_error', message: 'failed', status_code: 500 },
            { status: 500 },
          );
        }
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(screen.getByRole('button', { name: 'Device' }));
    await fireEvent.change(screen.getByLabelText('Choose an image'), {
      target: { files: [new File(['source'], 'cover.png', { type: 'image/png' })] },
    });
    await screen.findByRole('application');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await firstPutStarted;
    await fireEvent.keyDown(screen.getByRole('application'), {
      key: 'ArrowRight',
      shiftKey: true,
    });
    expect(screen.getByRole('application').getAttribute('aria-disabled')).toBe('true');
    finishFirstPut();
    await fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia).toHaveBeenCalledOnce();
    expect(putCount).toBe(2);
    client.clear();
  });

  it('closing after a failed library crop asks to discard', async () => {
    stubCanvas();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1200, height: 1000, close: vi.fn() }),
    );
    mocks.fetchOriginalBlob.mockResolvedValue(new Blob(['source'], { type: 'image/webp' }));
    mocks.uploadMedia.mockRejectedValue(new Error('network failed'));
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
    await fireEvent.click(await screen.findByRole('button', { name: 'Crop upload:wide.jpg' }));
    await screen.findByRole('application');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('alert');
    await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('dialog', { name: 'Discard artwork changes?' })).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });

  it('a server not_square on a library pick opens the crop with that image', async () => {
    stubCanvas();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1000, height: 1000, close: vi.fn() }),
    );
    mocks.fetchOriginalBlob.mockResolvedValue(new Blob(['source'], { type: 'image/jpeg' }));
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:square', 1000, 1000)],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, () =>
        HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'not square',
            status_code: 422,
            detail: { reason: 'not_square' },
          },
          { status: 422 },
        ),
      ),
    );
    const { client } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Use upload:square.jpg' }));
    expect(await screen.findByRole('application')).toBeTruthy();
    expect(mocks.fetchOriginalBlob).toHaveBeenCalledWith(
      expect.objectContaining({ asset_ref: 'upload:square' }),
      expect.any(AbortSignal),
    );
    client.clear();
  });

  it('a server format reason on a too-small image shows the size message instead of cropping', async () => {
    let startPut!: () => void;
    let finishPut!: () => void;
    const putStarted = new Promise<void>((resolve) => (startPut = resolve));
    const pendingPut = new Promise<void>((resolve) => (finishPut = resolve));
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:stale-small', 1000, 1000)],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async () => {
        startPut();
        await pendingPut;
        return HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'format not accepted',
            status_code: 422,
            detail: { reason: 'format_not_accepted' },
          },
          { status: 422 },
        );
      }),
    );
    const { client } = renderSheet();
    await fireEvent.click(
      await screen.findByRole('button', { name: 'Use upload:stale-small.jpg' }),
    );
    await putStarted;

    const cache = client.getQueryData(
      libraryKeys.list({ source: 'upload', media_type: 'image' }),
    ) as { pages: Array<{ items: LibraryAsset[] }> };
    Object.assign(cache.pages[0]!.items[0]!.media.original, {
      width: 700,
      height: 700,
      content_type: 'image/webp',
    });
    finishPut();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'This image is smaller than 800 pixels on an edge.',
    );
    expect(screen.queryByRole('application')).toBeNull();
    expect(mocks.fetchOriginalBlob).not.toHaveBeenCalled();
    client.clear();
  });

  it('a late result after leaving the track uses artwork toast messages', async () => {
    let finish!: () => void;
    let requestStarted!: () => void;
    const started = new Promise<void>((resolve) => (requestStarted = resolve));
    const gate = new Promise<void>((resolve) => (finish = resolve));
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:good', 1000, 1000)],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async () => {
        requestStarted();
        await gate;
        return HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Use upload:good.jpg' }));
    await started;
    unmount();
    finish();
    await waitFor(() =>
      expect(get(toasts)).toContainEqual(
        expect.objectContaining({
          type: 'error',
          message: 'Artwork could not be saved. Please try again.',
        }),
      ),
    );
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });

  it('a late artwork success toasts after the sheet unmounts without closing again', async () => {
    let finish!: () => void;
    let requestStarted!: () => void;
    const started = new Promise<void>((resolve) => (requestStarted = resolve));
    const gate = new Promise<void>((resolve) => (finish = resolve));
    server.use(
      http.get(`${BASE}/v1/library`, () =>
        HttpResponse.json({
          items: [image('upload:good', 1000, 1000)],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async () => {
        requestStarted();
        await gate;
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Use upload:good.jpg' }));
    await started;
    unmount();
    finish();
    await waitFor(() =>
      expect(get(toasts)).toContainEqual(
        expect.objectContaining({ type: 'success', message: 'Artwork saved.' }),
      ),
    );
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });
});
