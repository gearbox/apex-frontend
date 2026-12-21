import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import DeleteCastMemberDialog from './DeleteCastMemberDialog.svelte';
import { makeArtist } from '../../../../mocks/factories/studio';
import * as m from '$paraglide/messages';

afterEach(cleanup);

describe('DeleteCastMemberDialog', () => {
  it('keeps the blocker visible and links the performers to their profiles', () => {
    render(DeleteCastMemberDialog, {
      props: {
        name: 'Mira',
        memberId: 'cast-1',
        referenceCount: 2,
        blocked: true,
        blockers: 1,
        artists: [
          makeArtist({ id: 'artist-1', name: 'Mira Vale', performer_cast_member_id: 'cast-1' }),
        ],
        onconfirm: vi.fn(),
        oncancel: vi.fn(),
      },
    });
    expect(screen.getByText(m.studio_cast_delete_blocked({ name: 'Mira' }))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mira Vale' }).getAttribute('href')).toContain(
      '/artists/artist-1/profile',
    );
  });

  it('falls back to the count when no listed artist matches', () => {
    render(DeleteCastMemberDialog, {
      props: {
        name: 'Mira',
        memberId: 'cast-1',
        referenceCount: 0,
        blocked: true,
        blockers: 3,
        artists: [makeArtist({ id: 'artist-other', performer_cast_member_id: 'cast-other' })],
        onconfirm: vi.fn(),
        oncancel: vi.fn(),
      },
    });
    expect(screen.getByText(m.studio_cast_artists_count({ count: '3' }))).toBeTruthy();
  });
});
