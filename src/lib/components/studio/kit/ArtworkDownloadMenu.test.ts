import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { components } from '$lib/api/types';

const mocks = vi.hoisted(() => ({
  fetchOriginalBlob: vi.fn(),
  getOrFetchBlob: vi.fn(),
  prewarmMedia: vi.fn(),
  saveMedia: vi.fn(),
  downloadBlob: vi.fn(),
  shareFile: vi.fn(),
  resolveSaveCapabilities: vi.fn(),
  protectedOriginalCacheKey: vi.fn(),
  soundcloudJpeg: vi.fn(),
  toastSaveError: vi.fn(),
  addToast: vi.fn(),
}));
vi.mock('$lib/media/save/fetchOriginal', () => ({ fetchOriginalBlob: mocks.fetchOriginalBlob }));
vi.mock('$lib/media/save/blobCache', () => ({ getOrFetchBlob: mocks.getOrFetchBlob }));
vi.mock('$lib/media/save/prewarm', () => ({ prewarmMedia: mocks.prewarmMedia }));
vi.mock('$lib/media/save/saveMedia', () => ({ saveMedia: mocks.saveMedia }));
vi.mock('$lib/media/save/savers', () => ({
  downloadBlob: mocks.downloadBlob,
  shareFile: mocks.shareFile,
}));
vi.mock('$lib/media/save/capabilities', () => ({
  resolveSaveCapabilities: mocks.resolveSaveCapabilities,
}));
vi.mock('$lib/media/save/cacheKey', () => ({
  protectedOriginalCacheKey: mocks.protectedOriginalCacheKey,
}));
vi.mock('$lib/studio/artworkExport', () => ({
  ArtworkExportError: class ArtworkExportError extends Error {
    reason = 'too_large';
  },
  soundcloudJpeg: mocks.soundcloudJpeg,
}));
vi.mock('$lib/media/save/toastSaveError', () => ({ toastSaveError: mocks.toastSaveError }));
vi.mock('$lib/stores/toasts', () => ({ addToast: mocks.addToast }));
import ArtworkDownloadMenu from './ArtworkDownloadMenu.svelte';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const media: components['schemas']['MediaObject'] = {
  media_type: 'image',
  original: {
    url: '/v1/content/uploads/art',
    width: 1000,
    height: 1000,
    content_type: 'image/png',
    size_bytes: 42,
  },
  variants: [],
  asset_ref: null,
};

function changedMedia(): components['schemas']['MediaObject'] {
  return {
    ...media,
    original: { ...media.original, url: '/v1/content/uploads/other-art' },
  };
}

describe('ArtworkDownloadMenu', () => {
  it('prepares on the first tap and saves the JPEG only on the second tap', async () => {
    const original = new Blob(['png'], { type: 'image/png' });
    const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
    mocks.protectedOriginalCacheKey.mockReturnValue('key');
    mocks.getOrFetchBlob.mockResolvedValue(original);
    mocks.soundcloudJpeg.mockResolvedValue(jpeg);
    mocks.resolveSaveCapabilities.mockReturnValue(['download']);
    render(ArtworkDownloadMenu, { props: { media, title: 'Song title' } });
    await fireEvent.click(screen.getByText('Download'));
    await fireEvent.click(screen.getByRole('button', { name: 'SoundCloud JPEG' }));
    const save = await screen.findByRole('button', { name: 'Save SoundCloud JPEG' });
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
    await fireEvent.click(save);
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(File), 'song-title-soundcloud.jpg');
  });

  it('keeps Cyrillic titles in the file name', async () => {
    mocks.protectedOriginalCacheKey.mockReturnValue('key');
    mocks.getOrFetchBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    mocks.soundcloudJpeg.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
    mocks.resolveSaveCapabilities.mockReturnValue(['download']);
    render(ArtworkDownloadMenu, { props: { media, title: 'Змија' } });
    await fireEvent.click(screen.getByText('Download'));
    await fireEvent.click(screen.getByRole('button', { name: 'SoundCloud JPEG' }));
    const save = await screen.findByRole('button', { name: 'Save SoundCloud JPEG' });
    await fireEvent.click(save);
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(File), 'змија-soundcloud.jpg');
  });

  it('prewarms Original on pointer down and delegates the save to saveMedia', async () => {
    mocks.resolveSaveCapabilities.mockReturnValue(['download']);
    render(ArtworkDownloadMenu, { props: { media, title: 'Song title' } });
    await fireEvent.click(screen.getByText('Download'));
    const original = screen.getByRole('button', { name: 'Original' });
    await fireEvent.pointerDown(original);
    expect(mocks.prewarmMedia).toHaveBeenCalledWith(media);
    await fireEvent.click(original);
    expect(mocks.saveMedia).toHaveBeenCalledWith('download', media, 'Song title');
  });

  it('an artwork change discards the prepared JPEG', async () => {
    mocks.protectedOriginalCacheKey.mockReturnValue('key');
    mocks.getOrFetchBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    mocks.soundcloudJpeg.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
    const view = render(ArtworkDownloadMenu, { props: { media, title: 'Song title' } });
    await fireEvent.click(screen.getByText('Download'));
    await fireEvent.click(screen.getByRole('button', { name: 'SoundCloud JPEG' }));
    expect(await screen.findByRole('button', { name: 'Save SoundCloud JPEG' })).toBeTruthy();

    await view.rerender({ media: changedMedia(), title: 'Song title' });
    expect(screen.getByRole('button', { name: 'SoundCloud JPEG' })).toBeTruthy();
  });

  it('drops a preparation that finishes after the artwork changed', async () => {
    let finish!: (blob: Blob) => void;
    mocks.protectedOriginalCacheKey.mockReturnValue('key');
    mocks.getOrFetchBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    mocks.soundcloudJpeg.mockReturnValue(
      new Promise<Blob>((resolve) => {
        finish = resolve;
      }),
    );
    const view = render(ArtworkDownloadMenu, { props: { media, title: 'Song title' } });
    await fireEvent.click(screen.getByText('Download'));
    await fireEvent.click(screen.getByRole('button', { name: 'SoundCloud JPEG' }));
    await waitFor(() => expect(mocks.soundcloudJpeg).toHaveBeenCalledOnce());
    await view.rerender({ media: changedMedia(), title: 'Song title' });
    finish(new Blob(['jpeg'], { type: 'image/jpeg' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'SoundCloud JPEG' })).toBeTruthy(),
    );
    expect(screen.queryByRole('button', { name: 'Save SoundCloud JPEG' })).toBeNull();
  });

  it('toasts both too_large and generic export errors', async () => {
    mocks.protectedOriginalCacheKey.mockReturnValue('key');
    mocks.getOrFetchBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    const tooLarge = new (await import('$lib/studio/artworkExport')).ArtworkExportError(
      'too_large',
    );
    mocks.soundcloudJpeg.mockRejectedValueOnce(tooLarge);
    render(ArtworkDownloadMenu, { props: { media, title: 'Song title' } });
    await fireEvent.click(screen.getByText('Download'));
    await fireEvent.click(screen.getByRole('button', { name: 'SoundCloud JPEG' }));
    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith({
        type: 'error',
        message: "Couldn't make a JPEG smaller than 2 MB. Try a different image.",
      }),
    );

    cleanup();
    vi.clearAllMocks();
    mocks.protectedOriginalCacheKey.mockReturnValue('key');
    mocks.getOrFetchBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    const failure = new Error('encode failed');
    mocks.soundcloudJpeg.mockRejectedValueOnce(failure);
    render(ArtworkDownloadMenu, { props: { media, title: 'Song title' } });
    await fireEvent.click(screen.getByText('Download'));
    await fireEvent.click(screen.getByRole('button', { name: 'SoundCloud JPEG' }));
    await waitFor(() => expect(mocks.toastSaveError).toHaveBeenCalledWith(failure));
  });
});
