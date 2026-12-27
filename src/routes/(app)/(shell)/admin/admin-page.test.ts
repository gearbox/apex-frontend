import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { clearAuth, setUser } from '$lib/stores/auth';
import QueryHost, { hostProps } from '$lib/components/legal/testing/QueryHost.svelte';
import AdminPage from './+page.svelte';

beforeEach(() => clearAuth());
afterEach(() => {
  cleanup();
  clearAuth();
});

function field(name: string): Promise<HTMLInputElement> {
  return screen.findByRole<HTMLInputElement>('spinbutton', { name });
}

describe('admin page', () => {
  it('keeps unsaved sign-up bonus values while another tab is open', async () => {
    setUser(makeUserProfile({ role: 'superadmin' }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHost, { props: hostProps(queryClient, AdminPage, {}) });
    await fireEvent.click(screen.getByRole('tab', { name: 'Pricing' }));
    await fireEvent.input(await field('Tokens per new user'), { target: { value: '200' } });
    // Cleared on purpose: an empty field is a draft too, not "back to the server's value".
    await fireEvent.input(await field('Bonuses per 24 hours'), { target: { value: '' } });

    await fireEvent.click(screen.getByRole('tab', { name: 'Users' }));
    expect(screen.queryByRole('spinbutton', { name: 'Tokens per new user' })).toBeNull();
    await fireEvent.click(screen.getByRole('tab', { name: 'Pricing' }));

    expect((await field('Tokens per new user')).value).toBe('200');
    expect((await field('Bonuses per 24 hours')).value).toBe('');
  });
});
