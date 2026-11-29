import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import {
  makeLyricsVersion,
  makePlanVersion,
  makeProjectProfile,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { resetStudioRunsCapability } from '$lib/queries/studioRunsAvailability';
import { clearAuth, setAuth } from '$lib/stores/auth';
import { clearAllRunFormsForTesting } from '$lib/studio/runForms.svelte';
// Selection mode, Escape and focus return belong to the track page, so the page is under test.
import TrackPage from '../../../../routes/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]/+page.svelte';

vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  replaceState: vi.fn(),
}));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({
      params: { projectId: 'p', trackId: 't' },
      url: new URL('http://localhost/app/studio/p/tracks/t'),
      route: { id: '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]' },
    }),
  };
});

const track = makeTrackDetail({
  id: 't',
  library_project_id: 'p',
  title: 'Song',
  current_plan_version_id: 'plan-1',
  current_lyrics_version_id: 'lyrics-1',
  current_plan: makePlanVersion({
    id: 'plan-1',
    content: {
      title: 'Song',
      instrumental: false,
      references: [],
      sections: [
        { id: 'verse', kind: 'verse', label: 'Verse A' },
        { id: 'solo', kind: 'instrumental', label: 'Solo', instrumental: true },
        { id: 'chorus', kind: 'chorus', label: 'Chorus B' },
      ],
    },
  }),
  current_lyrics: makeLyricsVersion({
    id: 'lyrics-1',
    content: {
      language: 'en',
      sections: [
        { section_id: 'verse', lines: [{ text: 'first line' }, { text: 'second line' }] },
        { section_id: 'solo', lines: [{ text: 'never shown' }] },
        { section_id: 'chorus', lines: [{ text: 'chorus line' }] },
      ],
    },
  }),
});

let client: QueryClient;

beforeEach(() => {
  setAuth(
    {
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
      contentCookieExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
    makeUserProfile({ id: 'user-1' }),
  );
  server.use(
    http.get(`${BASE}/v1/studio/tracks/t`, () => HttpResponse.json(track)),
    http.get(`${BASE}/v1/studio/projects/p`, () =>
      HttpResponse.json(makeProjectProfile({ library_project_id: 'p' })),
    ),
    http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
      HttpResponse.json({ items: [], limit: 10, has_more: false, next_cursor: null }),
    ),
  );
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  clearAllRunFormsForTesting();
  resetStudioRunsCapability();
  clearAuth();
});

async function enterSelectionMode(): Promise<HTMLButtonElement> {
  render(QueryHarness, {
    props: { component: TrackPage as Component<object>, componentProps: {}, client },
  });
  const ai = (await screen.findByRole('button', { name: 'AI' })) as HTMLButtonElement;
  ai.focus();
  await fireEvent.click(ai);
  const kinds = await screen.findByRole('group', { name: 'Run type' });
  await fireEvent.click(within(kinds).getByRole('button', { name: 'Revise' }));
  await screen.findByRole('complementary', { name: 'Revision targets' });
  return ai;
}

/** The lyrics article of a section; the plan above repeats the section headings. */
function section(label: string): HTMLElement {
  const lyrics = screen.getByRole('heading', { name: 'Lyrics' }).closest('section')!;
  return within(lyrics).getByRole('heading', { name: label }).closest('article')!;
}

const wholeSection = (label: string) =>
  within(section(label)).getByRole('button', { name: 'Whole section' });
const line = (label: string, number: number) =>
  within(section(label)).getByRole('button', {
    name: `Select line ${number}`,
  }) as HTMLButtonElement;
const pressed = (element: HTMLElement) => element.getAttribute('aria-pressed');
const selectionBar = () => screen.getByRole('complementary', { name: 'Revision targets' });
const continueButton = () =>
  within(selectionBar()).getByRole('button', { name: 'Continue' }) as HTMLButtonElement;

describe('revise target selection', () => {
  it('a whole-section pick disables its lines', async () => {
    await enterSelectionMode();
    expect(continueButton().disabled).toBe(true);
    await fireEvent.click(line('Verse A', 2));
    expect(pressed(line('Verse A', 2))).toBe('true');

    await fireEvent.click(wholeSection('Verse A'));

    expect(pressed(wholeSection('Verse A'))).toBe('true');
    for (const number of [1, 2]) {
      expect(line('Verse A', number).disabled).toBe(true);
      expect(pressed(line('Verse A', number))).toBe('false');
    }
    expect(line('Chorus B', 1).disabled).toBe(false);
    // The earlier line pick is gone, so the two selections can never overlap.
    expect(selectionBar().textContent).toContain('Sections: 1 · Lines: 0');
    expect(continueButton().disabled).toBe(false);

    await fireEvent.click(wholeSection('Verse A'));
    expect(line('Verse A', 1).disabled).toBe(false);
    expect(selectionBar().textContent).toContain('Sections: 0 · Lines: 0');
  });

  it('instrumental sections cannot be picked', async () => {
    await enterSelectionMode();

    const solo = section('Solo');
    expect(within(solo).queryByRole('button')).toBeNull();
    expect(within(solo).queryByText('never shown')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Whole section' })).toHaveLength(2);
  });

  it('keyboard selection and Escape returns focus', async () => {
    const ai = await enterSelectionMode();
    const target = line('Chorus B', 1);

    // Native buttons are what make Enter and Space work; the browser turns both into a click.
    // The Playwright flow presses the real keys.
    expect(target.tagName).toBe('BUTTON');
    expect(target.type).toBe('button');
    expect(target.tabIndex).toBe(0);
    target.focus();
    expect(document.activeElement).toBe(target);
    await fireEvent.click(target);
    expect(pressed(line('Chorus B', 1))).toBe('true');

    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Revision targets' })).toBeNull(),
    );
    expect(screen.queryByRole('button', { name: 'Whole section' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(ai));
  });
});
