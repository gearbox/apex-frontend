import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import ArtistsCastSwitch from './ArtistsCastSwitch.svelte';
import * as m from '$paraglide/messages';

const store = vi.hoisted(() => ({
  page: undefined as { subscribe: (run: (value: unknown) => void) => () => void } | undefined,
}));
vi.mock('$app/stores', async () => {
  const { writable: createWritable } = await import('svelte/store');
  store.page = createWritable({ url: new URL('http://localhost/app/cast') }) as never;
  return { page: store.page };
});

afterEach(cleanup);

describe('ArtistsCastSwitch', () => {
  it('marks the active hub and gives both destinations page links', () => {
    render(ArtistsCastSwitch);
    const nav = screen.getByRole('navigation', { name: m.studio_cast_switch_aria() });
    expect(nav.querySelectorAll('a')).toHaveLength(2);
    expect(
      screen.getByRole('link', { name: m.studio_cast_title() }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen.getByRole('link', { name: m.artists_title() }).getAttribute('aria-current'),
    ).toBeNull();
  });
});
