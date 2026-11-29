import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../tests/QueryHarness.svelte';
import Media from './Media.svelte';
import type { components } from '$lib/api/types';

type MediaObject = components['schemas']['MediaObject'];

function makeImageMedia(): MediaObject {
  return {
    media_type: 'image',
    original: {
      url: '/v1/content/outputs/img',
      width: 1024,
      height: 1024,
      content_type: 'image/png',
      size_bytes: 102400,
    },
    variants: [
      { label: 'sm', width: 150, height: 150, url: '/v1/content/outputs/img_sm' },
      { label: 'md', width: 512, height: 512, url: '/v1/content/outputs/img_md' },
    ],
  };
}

function makeVideoMedia(): MediaObject {
  return {
    media_type: 'video',
    original: {
      url: '/v1/content/outputs/vid',
      width: null,
      height: null,
      content_type: 'video/mp4',
      size_bytes: 5000000,
    },
    variants: [{ label: 'sm', width: 150, height: 84, url: '/v1/content/outputs/vid_poster_sm' }],
  };
}

function makeAudioMedia(): MediaObject {
  return {
    media_type: 'audio',
    original: {
      url: '/v1/content/uploads/audio',
      width: null,
      height: null,
      content_type: 'audio/mpeg',
      size_bytes: 1000,
    },
    variants: [],
    asset_ref: null,
  };
}

describe('Media', () => {
  it('renders an img for media_type: image', () => {
    const { container } = render(Media, { props: { media: makeImageMedia(), alt: 'test image' } });
    expect(container.querySelector('img')).not.toBeNull();
    expect(container.querySelector('video')).toBeNull();
  });

  it('renders a video for media_type: video', () => {
    const { container } = render(Media, { props: { media: makeVideoMedia(), preload: 'none' } });
    expect(container.querySelector('video')).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('video')?.getAttribute('preload')).toBe('none');
  });

  it('renders audio through the custom player', () => {
    const { container, getByRole } = render(QueryHarness, {
      props: {
        component: Media as Component<object>,
        componentProps: { media: makeAudioMedia() },
        client: new QueryClient(),
      },
    });
    expect(container.querySelector('audio')).not.toBeNull();
    expect(container.querySelector('audio')?.hasAttribute('controls')).toBe(false);
    expect(getByRole('button', { name: 'Play audio' })).toBeTruthy();
  });

  it('degrades unknown future media kinds to a neutral tile', () => {
    const unknown = { ...makeImageMedia(), media_type: 'unknown' } as unknown as MediaObject;
    const { container, getByText } = render(Media, { props: { media: unknown } });
    expect(getByText('Unsupported media type: unknown')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('video')).toBeNull();
  });
});
