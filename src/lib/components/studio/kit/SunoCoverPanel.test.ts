import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { makeTrackAudio } from '../../../../mocks/factories/studio';
import SunoCoverPanel from './SunoCoverPanel.svelte';

const connectionMocks = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock('$lib/queries/sunoLink', async (importOriginal) => {
  const actual = await importOriginal<typeof import('$lib/queries/sunoLink')>();
  return { ...actual, startSunoConnect: connectionMocks.start };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SunoCoverPanel', () => {
  it.each(['not_connected', 'reauth'] as const)(
    'shows the connect prompt for %s',
    async (connection) => {
      render(SunoCoverPanel, {
        props: {
          audios: [],
          connection,
          returnTo: '/app/studio/project-a/tracks/track-a',
          busy: false,
          importingAudioId: null,
          refreshError: false,
          onuse: vi.fn(),
          onretry: vi.fn(),
        },
      });

      const button = screen.getByRole('button', {
        name: connection === 'reauth' ? 'Reconnect' : 'Connect Suno',
      });
      expect(button).toBeTruthy();
      await fireEvent.click(button);
      expect(connectionMocks.start).toHaveBeenCalledWith('/app/studio/project-a/tracks/track-a');
    },
  );

  it('shows rows with current status and a named 44px action', async () => {
    const current = makeTrackAudio({
      id: 'audio-current',
      version_number: 4,
      label: 'Final mix',
      is_current: true,
      origin: 'suno',
      external: { provider: 'suno', ref: 'cover-current' },
    });
    const older = makeTrackAudio({
      id: 'audio-older',
      version_number: 2,
      origin: 'suno',
      external: { provider: 'suno', ref: 'cover-older' },
    });
    const onuse = vi.fn();
    render(SunoCoverPanel, {
      props: {
        audios: [current, older],
        connection: 'active',
        returnTo: '/app/studio/project-a/tracks/track-a',
        busy: false,
        importingAudioId: null,
        refreshError: false,
        onuse,
        onretry: vi.fn(),
      },
    });

    expect(screen.getByText(/Use the cover of one of this track's Suno songs\./)).toBeTruthy();
    expect(screen.getByText('v4')).toBeTruthy();
    expect(screen.getByText('Final mix')).toBeTruthy();
    expect(screen.getByText('Current')).toBeTruthy();
    const useButton = screen.getByRole('button', { name: 'Use cover for version 4' });
    expect(useButton.className).toContain('min-h-11');
    await fireEvent.click(useButton);
    expect(onuse).toHaveBeenCalledWith(current);
  });

  it('marks the pending row busy and disables every import action', () => {
    const first = makeTrackAudio({
      id: 'audio-current',
      version_number: 4,
      origin: 'suno',
      external: { provider: 'suno', ref: 'cover-current' },
    });
    const second = makeTrackAudio({
      id: 'audio-older',
      version_number: 2,
      origin: 'suno',
      external: { provider: 'suno', ref: 'cover-older' },
    });
    render(SunoCoverPanel, {
      props: {
        audios: [first, second],
        connection: 'active',
        returnTo: '/app/studio/project-a/tracks/track-a',
        busy: true,
        importingAudioId: 'audio-older',
        refreshError: false,
        onuse: vi.fn(),
        onretry: vi.fn(),
      },
    });

    const pending = screen.getByRole('button', { name: 'Use cover for version 2' });
    expect(pending.textContent).toContain('Getting the cover…');
    expect(pending.getAttribute('aria-busy')).toBe('true');
    expect(pending.getAttribute('aria-disabled')).toBe('true');
    expect(pending.hasAttribute('disabled')).toBe(false);
    expect(
      screen.getByRole('button', { name: 'Use cover for version 4' }).getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('the pending row keeps focus and is inert', async () => {
    const audio = makeTrackAudio({
      id: 'audio-pending',
      version_number: 1,
      origin: 'suno',
      external: { provider: 'suno', ref: 'cover-pending' },
    });
    const onuse = vi.fn();
    render(SunoCoverPanel, {
      props: {
        audios: [audio],
        connection: 'active',
        returnTo: '/app/studio/project-a/tracks/track-a',
        busy: true,
        importingAudioId: audio.id,
        refreshError: false,
        onuse,
        onretry: vi.fn(),
      },
    });

    const pending = screen.getByRole('button', { name: 'Use cover for version 1' });
    pending.focus();
    expect(document.activeElement).toBe(pending);
    expect(pending.hasAttribute('disabled')).toBe(false);
    expect(pending.getAttribute('aria-disabled')).toBe('true');
    await fireEvent.click(pending);
    expect(onuse).not.toHaveBeenCalled();
  });

  it('refetch error keeps rows and offers retry', async () => {
    const onretry = vi.fn();
    const audio = makeTrackAudio({
      id: 'audio-current',
      version_number: 4,
      origin: 'suno',
      external: { provider: 'suno', ref: 'cover-current' },
    });
    render(SunoCoverPanel, {
      props: {
        audios: [audio],
        connection: 'active',
        returnTo: '/app/studio/project-a/tracks/track-a',
        busy: false,
        importingAudioId: null,
        refreshError: true,
        onuse: vi.fn(),
        onretry,
      },
    });

    const notice = screen.getByRole('status');
    expect(within(notice).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use cover for version 4' })).toBeTruthy();
    await fireEvent.click(within(notice).getByRole('button', { name: 'Try again' }));
    expect(onretry).toHaveBeenCalledOnce();
  });
});
