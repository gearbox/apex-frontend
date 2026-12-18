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
import { makeLibraryAssetDetail, makeLibraryAssetItem } from '../../../../mocks/factories/library';
import { makeStandardImageMedia } from '../../../../mocks/factories/media';
import { makeSunoConnection, makeTrack, makeTrackAudio } from '../../../../mocks/factories/studio';
import { libraryKeys } from '$lib/queries/library';
import { studioKeys } from '$lib/queries/studio';
import { sunoKeys } from '$lib/queries/sunoLink';
import type { ArtworkOwner } from '$lib/studio/artwork';
import { clearToasts, toasts } from '$lib/stores/toasts';
import * as m from '$paraglide/messages';
const mocks = vi.hoisted(() => ({ uploadMedia: vi.fn(), fetchOriginalBlob: vi.fn() }));
const navigation = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$lib/api/upload', () => ({ uploadMedia: mocks.uploadMedia }));
vi.mock('$lib/media/save/fetchOriginal', () => ({ fetchOriginalBlob: mocks.fetchOriginalBlob }));
vi.mock('$app/navigation', () => navigation);
import ArtworkSheet from './ArtworkSheet.svelte';

type LibraryAsset = components['schemas']['LibraryAssetItem'];
type TrackAudio = components['schemas']['TrackAudioOut'];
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

const defaultOwner: ArtworkOwner = { kind: 'track', projectId: 'p', trackId: 't1' };

function renderSheet(onclose = vi.fn(), owner: ArtworkOwner = defaultOwner) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: ArtworkSheet as Component<object>,
      componentProps: {
        owner,
        title: 'Song',
        onclose,
      },
      client,
    },
  });
  return { ...view, client, onclose };
}

function sunoAudio(overrides: Partial<TrackAudio> = {}): TrackAudio {
  return makeTrackAudio({
    id: 'audio-suno-1',
    track_id: 't1',
    version_number: 1,
    origin: 'suno',
    external: { provider: 'suno', ref: 'cover-square' },
    ...overrides,
  });
}

function installSunoAudioApi(
  state: 'active' | 'not_connected' | 'reauth' | 'off' | 'error',
  audios: TrackAudio[],
  audioError = false,
) {
  let connectionRequests = 0;
  let audioRequests = 0;
  server.use(
    http.get(`${BASE}/v1/integrations/suno`, () => {
      connectionRequests++;
      if (state === 'off')
        return HttpResponse.json(
          { error: 'not_found', message: 'Not found', status_code: 404 },
          { status: 404 },
        );
      if (state === 'error')
        return HttpResponse.json(
          { error: 'service_unavailable', message: 'Failed', status_code: 503 },
          { status: 503 },
        );
      return HttpResponse.json(
        makeSunoConnection({
          connected: state !== 'not_connected',
          status: state === 'reauth' ? 'reauth_required' : state === 'active' ? 'active' : null,
        }),
      );
    }),
    http.get(`${BASE}/v1/studio/tracks/t1/audio`, () => {
      audioRequests++;
      if (audioError)
        return HttpResponse.json(
          { error: 'server_error', message: 'Failed', status_code: 500 },
          { status: 500 },
        );
      return HttpResponse.json({ items: audios, limit: 30, has_more: false, next_cursor: null });
    }),
  );
  return {
    get connectionRequests() {
      return connectionRequests;
    },
    get audioRequests() {
      return audioRequests;
    },
  };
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

  it.each([
    ['active connection', 'active', [sunoAudio()], false, true],
    ['not connected', 'not_connected', [sunoAudio()], false, true],
    ['reauth required', 'reauth', [sunoAudio()], false, true],
    ['connection off', 'off', [sunoAudio()], false, false],
    ['connection error', 'error', [sunoAudio()], false, false],
    ['no Suno audio', 'active', [makeTrackAudio({ id: 'audio-upload' })], false, false],
    ['audio first-load error', 'active', [sunoAudio()], true, false],
  ] as const)('suno tab visibility: %s', async (_name, state, audios, audioError, visible) => {
    const api = installSunoAudioApi(state, [...audios], audioError);
    const { client } = renderSheet();
    await waitFor(() => expect(api.connectionRequests).toBeGreaterThan(0));
    await waitFor(() => expect(api.audioRequests).toBeGreaterThan(0));
    await waitFor(
      () => {
        expect(client.getQueryState(sunoKeys.connection())?.fetchStatus).toBe('idle');
        expect(client.getQueryState(studioKeys.audio('t1'))?.fetchStatus).toBe('idle');
      },
      { timeout: 3000 },
    );
    if (visible) await screen.findByRole('button', { name: 'Suno' });
    else expect(screen.queryByRole('button', { name: 'Suno' })).toBeNull();
    client.clear();
  });

  it('never shows the Suno tab for project artwork', async () => {
    const api = installSunoAudioApi('active', [sunoAudio()]);
    const { client } = renderSheet(vi.fn(), { kind: 'project', projectId: 'p' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Library' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Suno' })).toBeNull();
    expect(api.connectionRequests).toBe(0);
    expect(api.audioRequests).toBe(0);
    client.clear();
  });

  it("uses the tapped version's cover", async () => {
    const audio = sunoAudio({
      id: 'audio-suno-3',
      version_number: 3,
      label: 'Cover choice',
      is_current: true,
    });
    installSunoAudioApi('active', [audio]);
    let body: unknown;
    let requestPath = '';
    let finishImport!: () => void;
    let startImport!: () => void;
    const importGate = new Promise<void>((resolve) => (finishImport = resolve));
    const importStarted = new Promise<void>((resolve) => (startImport = resolve));
    server.use(
      http.post(
        `${BASE}/v1/studio/audio/audio-suno-3/artwork/imports/suno`,
        async ({ request }) => {
          startImport();
          await importGate;
          requestPath = new URL(request.url).pathname;
          body = await request.json();
          const track = makeTrack({ id: 't1', library_project_id: 'p' });
          return HttpResponse.json({
            ...track,
            artwork: {
              source: 'track',
              distribution_ready: false,
              asset: { ...image('upload:suno-art', 1024, 1024).media, asset_ref: null },
            },
          });
        },
      ),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 3' }));
    await importStarted;
    const newlyCurrent = sunoAudio({
      id: 'audio-suno-new-current',
      version_number: 8,
      is_current: true,
    });
    client.setQueryData(studioKeys.audio('t1'), {
      pages: [
        {
          items: [newlyCurrent, { ...audio, is_current: false }],
          limit: 30,
          has_more: false,
          next_cursor: null,
        },
      ],
      pageParams: [null],
    });
    finishImport();
    await waitFor(() => expect(body).toEqual({}));
    expect(requestPath).toBe('/v1/studio/audio/audio-suno-3/artwork/imports/suno');
    expect(onclose).toHaveBeenCalledOnce();
    client.clear();
  });

  it('crops a refused cover and saves the cropped JPEG as track art', async () => {
    stubCanvas();
    const bitmap = { width: 1600, height: 1200, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    mocks.fetchOriginalBlob.mockResolvedValue(new Blob(['cover'], { type: 'image/jpeg' }));
    mocks.uploadMedia.mockResolvedValue({ media: { asset_ref: 'upload:suno-cropped' } });
    const audio = sunoAudio({
      id: 'audio-suno-wide',
      external: { provider: 'suno', ref: 'cover-wide' },
    });
    installSunoAudioApi('active', [audio]);
    const refusedAsset = image('upload:suno-wide-cover', 1600, 1200);
    let putBody: unknown;
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-suno-wide/artwork/imports/suno`, () =>
        HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'Cover must be square.',
            status_code: 422,
            detail: {
              reason: 'not_square',
              width: 1600,
              height: 1200,
              content_type: 'image/jpeg',
              asset: 'upload:suno-wide-cover',
            },
          },
          { status: 422 },
        ),
      ),
      http.get(`${BASE}/v1/library/assets/:asset_ref`, () =>
        HttpResponse.json(makeLibraryAssetDetail({ ...refusedAsset })),
      ),
      http.put(`${BASE}/v1/studio/tracks/t1/artwork`, async ({ request }) => {
        putBody = await request.json();
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 1' }));
    await screen.findByRole('application', { name: 'Track art for Song' });
    expect(screen.getByRole('status').textContent).toContain('crop it to use it');
    expect(mocks.fetchOriginalBlob).toHaveBeenCalledWith(
      expect.objectContaining({ asset_ref: 'upload:suno-wide-cover' }),
      expect.any(AbortSignal),
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(mocks.uploadMedia).toHaveBeenCalledOnce();
    expect(mocks.uploadMedia.mock.calls[0]?.[0].type).toBe('image/jpeg');
    expect(putBody).toEqual({ asset: 'upload:suno-cropped' });
    client.clear();
  });

  it('does not crop a refused cover that stays too small', async () => {
    const audio = sunoAudio({ id: 'audio-suno-short' });
    installSunoAudioApi('active', [audio]);
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-suno-short/artwork/imports/suno`, () =>
        HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'Cover must be square.',
            status_code: 422,
            detail: {
              reason: 'not_square',
              width: 1024,
              height: 640,
              content_type: 'image/jpeg',
              asset: 'upload:suno-short-cover',
            },
          },
          { status: 422 },
        ),
      ),
      http.get(`${BASE}/v1/library/assets/:asset_ref`, () =>
        HttpResponse.json(
          makeLibraryAssetDetail({ ...image('upload:suno-short-cover', 1024, 640) }),
        ),
      ),
    );
    const { client } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 1' }));
    const alert = await screen.findByText(/smaller than 800 pixels/);
    expect(alert.textContent).toContain('smaller than 800 pixels');
    expect(alert.textContent).toContain('saved to your library');
    expect(screen.queryByRole('application')).toBeNull();
    expect(mocks.fetchOriginalBlob).not.toHaveBeenCalled();
    client.clear();
  });

  it("a refused cover that can't be loaded shows one library hint", async () => {
    const audio = sunoAudio({ id: 'audio-suno-gone-cover' });
    installSunoAudioApi('active', [audio]);
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-suno-gone-cover/artwork/imports/suno`, () =>
        HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'Cover must be square.',
            status_code: 422,
            detail: { reason: 'not_square', asset: 'upload:gone-cover' },
          },
          { status: 422 },
        ),
      ),
      http.get(`${BASE}/v1/library/assets/:asset_ref`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Asset unavailable', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    const { client } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 1' }));
    await waitFor(() =>
      expect(screen.getAllByRole('alert').map((alert) => alert.textContent?.trim())).toEqual([
        m.studio_suno_cover_needs_crop_library(),
      ]),
    );
    expect(screen.queryByText(/could not be saved/i)).toBeNull();
    client.clear();
  });

  it('falls back to Library when Suno versions disappear', async () => {
    let audioRows = [sunoAudio()];
    installSunoAudioApi('active', audioRows);
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t1/audio`, () =>
        HttpResponse.json({ items: audioRows, limit: 30, has_more: false, next_cursor: null }),
      ),
    );
    const { client } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    audioRows = [];
    await client.invalidateQueries({ queryKey: studioKeys.audio('t1'), exact: true });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Suno' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Library' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    client.clear();
  });

  it('an open crop of a refused cover survives the Suno tab disappearing', async () => {
    stubCanvas();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 1600, height: 1200, close: vi.fn() }),
    );
    mocks.fetchOriginalBlob.mockResolvedValue(new Blob(['cover'], { type: 'image/jpeg' }));
    const audio = sunoAudio({ id: 'audio-suno-crop-survives' });
    installSunoAudioApi('active', [audio]);
    const refused = image('upload:crop-survives', 1600, 1200);
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-suno-crop-survives/artwork/imports/suno`, () =>
        HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'Cover must be square.',
            status_code: 422,
            detail: {
              reason: 'not_square',
              width: 1600,
              height: 1200,
              content_type: 'image/jpeg',
              asset: 'upload:crop-survives',
            },
          },
          { status: 422 },
        ),
      ),
      http.get(`${BASE}/v1/library/assets/:asset_ref`, () =>
        HttpResponse.json(makeLibraryAssetDetail({ ...refused })),
      ),
    );
    const { client } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 1' }));
    const cropper = await screen.findByRole('application', { name: 'Track art for Song' });

    client.setQueryData(sunoKeys.connection(), null);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('application', { name: 'Track art for Song' })).toBe(cropper);
    await fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Library' }).getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
    client.clear();
  });

  it('close and Escape are ignored while a Suno import is pending', async () => {
    let finishImport!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (finishImport = resolve));
    const startedImport = new Promise<void>((resolve) => (started = resolve));
    const audio = sunoAudio({ id: 'audio-suno-pending' });
    installSunoAudioApi('active', [audio]);
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-suno-pending/artwork/imports/suno`, async () => {
        started();
        await gate;
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client, onclose } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 1' }));
    await startedImport;
    const sheet = screen.getByRole('dialog', { name: 'Artwork' });
    const pending = screen.getByRole('button', { name: 'Use cover for version 1' });
    expect(pending.getAttribute('aria-busy')).toBe('true');
    expect(pending.textContent).toContain('Getting the cover…');
    for (const tabName of ['Library', 'Device', 'Suno'])
      expect(screen.getByRole('button', { name: tabName }).hasAttribute('disabled')).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(onclose).not.toHaveBeenCalled();
    finishImport();
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    client.clear();
  });

  it.each([
    {
      name: 'with asset detail',
      asset: 'upload:late-cover',
      message:
        "Suno's cover isn't a square JPEG or PNG. It was saved to your library; open Artwork to crop it.",
    },
    {
      name: 'without detail.asset',
      asset: undefined,
      message: m.studio_suno_cover_needs_crop_later(),
    },
  ])('late refusal $name after close only toasts', async ({ asset, message }) => {
    let finishImport!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (finishImport = resolve));
    const startedImport = new Promise<void>((resolve) => (started = resolve));
    const audio = sunoAudio({ id: 'audio-suno-late' });
    installSunoAudioApi('active', [audio]);
    let assetRequests = 0;
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-suno-late/artwork/imports/suno`, async () => {
        started();
        await gate;
        return HttpResponse.json(
          {
            error: 'artwork_not_eligible',
            message: 'Cover must be square.',
            status_code: 422,
            detail: {
              reason: 'not_square',
              width: 1200,
              height: 800,
              content_type: 'image/jpeg',
              ...(asset ? { asset } : {}),
            },
          },
          { status: 422 },
        );
      }),
      http.get(`${BASE}/v1/library/assets/:asset_ref`, () => {
        assetRequests++;
        return HttpResponse.json(
          makeLibraryAssetDetail({ ...image('upload:late-cover', 1200, 800) }),
        );
      }),
    );
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.click(await screen.findByRole('button', { name: 'Suno' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Use cover for version 1' }));
    await startedImport;
    unmount();
    finishImport();
    await waitFor(() =>
      expect(get(toasts)).toContainEqual(
        expect.objectContaining({
          type: 'error',
          message,
        }),
      ),
    );
    expect(assetRequests).toBe(0);
    expect(mocks.fetchOriginalBlob).not.toHaveBeenCalled();
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });
});
