import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { components } from '$lib/api/types';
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
