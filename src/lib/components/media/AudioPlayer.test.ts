import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { installMediaElementStubs } from '$lib/media/testing/mediaElementStubs';
import { __resetContentCookieServiceForTesting } from '$lib/services/contentCookie';
import type { components } from '$lib/api/types';
import AudioPlayer from './AudioPlayer.svelte';
import AudioPlayerPairHarness from './AudioPlayerPairHarness.svelte';
import { http, HttpResponse } from 'msw';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL } from '../../../mocks/config';

type MediaObject = components['schemas']['MediaObject'];
let restoreMediaStubs: () => void;

beforeAll(() => {
  restoreMediaStubs = installMediaElementStubs();
});

afterAll(() => restoreMediaStubs());

beforeEach(() => __resetContentCookieServiceForTesting());

function audio(id: string): MediaObject {
  return {
    media_type: 'audio',
    original: {
      url: `/v1/content/uploads/${id}`,
      width: null,
      height: null,
      content_type: 'audio/mpeg',
      size_bytes: 1000,
    },
    variants: [],
    asset_ref: `upload:${id}`,
  };
}

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderPlayer(media: MediaObject, variant: 'full' | 'compact', label?: string) {
  return render(QueryHarness, {
    props: {
      component: AudioPlayer as Component<object>,
      componentProps: { media, variant, label },
      client: client(),
    },
  });
}

function renderStreamPlayer(stream: { url: string; durationMs: number | null }) {
  return render(QueryHarness, {
    props: {
      component: AudioPlayer as Component<object>,
      componentProps: { stream, variant: 'compact' },
      client: client(),
    },
  });
}

function setDuration(audioElement: HTMLAudioElement, value: number): void {
  Object.defineProperty(audioElement, 'duration', { configurable: true, value });
  audioElement.dispatchEvent(new Event('durationchange'));
}

describe('AudioPlayer', () => {
  it('a labelled player is a named group', () => {
    const { container } = renderPlayer(audio('labelled'), 'compact', 'Take A');
    const wrapper = container.querySelector('[aria-label="Take A"]');
    expect(wrapper?.getAttribute('role')).toBe('group');
  });

  it('an unlabeled player has no aria-label', () => {
    const { container } = renderPlayer(audio('unlabelled'), 'compact');
    const play = container.querySelector('button[aria-label="Play audio"]');
    expect(play?.parentElement?.getAttribute('aria-label')).toBeNull();
    expect(play?.parentElement?.getAttribute('role')).toBeNull();
  });

  it('compact does not fetch peaks and leaves the audio bytes lazy', async () => {
    let peakRequests = 0;
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library/assets/:assetRef/peaks`, () => {
        peakRequests += 1;
        return HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] });
      }),
    );
    const { container, unmount } = renderPlayer(audio('compact'), 'compact');
    await waitFor(() =>
      expect(container.querySelector('audio')?.getAttribute('preload')).toBe('none'),
    );
    expect(peakRequests).toBe(0);
    unmount();
  });

  it('stream playback stays lazy, avoids peaks, and disables seeking until duration is finite', async () => {
    let peakRequests = 0;
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library/assets/:assetRef/peaks`, () => {
        peakRequests += 1;
        return HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] });
      }),
    );
    const { container, getByRole } = renderStreamPlayer({
      url: '/v1/content/suno-songs/song-stream',
      durationMs: null,
    });
    const audioElement = container.querySelector('audio')!;
    expect(audioElement.getAttribute('preload')).toBe('none');
    setDuration(audioElement, Number.POSITIVE_INFINITY);
    const slider = getByRole('slider');
    expect(slider.getAttribute('aria-disabled')).toBe('true');
    expect(slider.getAttribute('aria-valuetext')).toBe('00:00');
    await fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    slider.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      right: 100,
      top: 0,
      bottom: 10,
      width: 100,
      height: 10,
      toJSON: () => ({}),
    });
    await fireEvent.pointerDown(slider, { clientX: 60, pointerId: 1 });
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    setDuration(audioElement, 120);
    await waitFor(() => expect(slider.getAttribute('aria-disabled')).toBeNull());
    await fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuenow')).toBe('5');
    expect(peakRequests).toBe(0);
  });

  it('seeks with the keyboard and by pointer', async () => {
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library/assets/:assetRef/peaks`, () =>
        HttpResponse.json({
          version: 1,
          buckets: 1024,
          level: 'overview',
          peaks: Array(2048).fill(0),
        }),
      ),
    );
    const { container, getByRole } = renderPlayer(audio('seek'), 'full');
    const audioElement = container.querySelector('audio')!;
    setDuration(audioElement, 120);
    const slider = getByRole('slider');
    await fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuenow')).toBe('5');
    await fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(slider.getAttribute('aria-valuenow')).toBe('20');
    await fireEvent.keyDown(slider, { key: 'End' });
    expect(slider.getAttribute('aria-valuenow')).toBe('120');
    slider.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      right: 100,
      top: 0,
      bottom: 40,
      width: 100,
      height: 40,
      toJSON: () => ({}),
    });
    await fireEvent.pointerDown(slider, { clientX: 25, pointerId: 1 });
    expect(slider.getAttribute('aria-valuenow')).toBe('30');
  });

  it('shows a flat waveform and still seeks when peaks fail', async () => {
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library/assets/:assetRef/peaks`, () =>
        HttpResponse.json(
          { error: 'unavailable', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    const { container, getByRole } = renderPlayer(audio('peaks-error'), 'full');
    const audioElement = container.querySelector('audio')!;
    setDuration(audioElement, 90);
    const slider = getByRole('slider');
    await waitFor(() => expect(container.querySelectorAll('svg rect').length).toBeGreaterThan(0));
    expect(
      new Set([...container.querySelectorAll('svg rect')].map((bar) => bar.getAttribute('height'))),
    ).toEqual(new Set(['1']));
    await fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuenow')).toBe('5');
  });

  it('pauses the first player when the second starts and pauses on unmount', async () => {
    const first = audio('first');
    const second = audio('second');
    const { container, getAllByRole, unmount } = render(QueryHarness, {
      props: {
        component: AudioPlayerPairHarness as Component<object>,
        componentProps: { first, second },
        client: client(),
      },
    });
    const playButtons = getAllByRole('button', { name: 'Play audio' });
    await fireEvent.click(playButtons[0]);
    const audioElements = container.querySelectorAll('audio');
    expect(audioElements[0].paused).toBe(false);
    await fireEvent.click(getAllByRole('button', { name: 'Play audio' })[0]);
    expect(audioElements[0].paused).toBe(true);
    expect(audioElements[1].paused).toBe(false);
    unmount();
    expect(audioElements[1].paused).toBe(true);
  });
});
