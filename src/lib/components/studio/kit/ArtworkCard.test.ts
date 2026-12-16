import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { components } from '$lib/api/types';
const mocks = vi.hoisted(() => ({ recoverContentAccess: vi.fn() }));
vi.mock('$lib/media/contentAccessRecovery', () => ({
  recoverContentAccess: mocks.recoverContentAccess,
}));
import ArtworkCard from './ArtworkCard.svelte';

type Artwork = components['schemas']['ArtworkOut'];
const artwork = (source: Artwork['source'], ready: boolean): Artwork => ({
  source,
  distribution_ready: ready,
  asset: {
    media_type: 'image',
    original: {
      url: '/v1/content/uploads/cover.jpg',
      width: 3000,
      height: 3000,
      content_type: 'image/jpeg',
      size_bytes: 200_000,
    },
    variants: [{ label: 'md', width: 512, height: 512, url: '/v1/content/uploads/cover-md.webp' }],
    asset_ref: null,
  },
});

describe('ArtworkCard', () => {
  it('renders through MediaImage with responsive sources and content recovery', async () => {
    mocks.recoverContentAccess.mockResolvedValue({ ok: true, via: 'remint' });
    const image = artwork('track', false);
    image.asset.variants = [
      { label: 'md', width: 512, height: 512, url: '/v1/content/uploads/cover-md.webp' },
    ];
    render(ArtworkCard, {
      props: {
        owner: { kind: 'track', projectId: 'p', trackId: 't' },
        artwork: image,
        title: 'Track title',
        onchange: vi.fn(),
        onremove: vi.fn(),
      },
    });
    const img = screen.getByAltText('Track art for Track title');
    expect(img.getAttribute('srcset')).toContain('512w');
    await fireEvent.error(img);
    await waitFor(() => expect(mocks.recoverContentAccess).toHaveBeenCalledOnce());
  });

  it('shows fallback album art and its server chip without a remove action', () => {
    render(ArtworkCard, {
      props: {
        owner: { kind: 'track', projectId: 'p', trackId: 't' },
        artwork: artwork('project', true),
        title: 'Track title',
        canRemove: false,
        onchange: vi.fn(),
        onremove: vi.fn(),
      },
    });
    expect(screen.getByText('Album art')).toBeTruthy();
    expect(screen.getByText('Ready for stores')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove track art' })).toBeNull();
    expect(screen.getByAltText('Track art for Track title')).toBeTruthy();
  });

  it('shows the server small-art chip for non-distribution-ready art', () => {
    render(ArtworkCard, {
      props: {
        owner: { kind: 'project', projectId: 'p' },
        artwork: artwork('project', false),
        title: 'Album title',
        canRemove: true,
        onchange: vi.fn(),
        onremove: vi.fn(),
      },
    });
    expect(screen.getByText('SoundCloud size · stores need 3000 px')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(screen.getByAltText('Album art for Album title')).toBeTruthy();
  });
});
