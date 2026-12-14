import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { feedbackDialog } from '$lib/stores/feedbackDialog.svelte';
import { markLegalReacceptanceRequired, resetLegalState } from '$lib/stores/legal';
import AccountOverlays from './AccountOverlays.svelte';

vi.mock('$lib/queries/legal', () => {
  const document = {
    doc_type: 'terms',
    version: '2026-12-01',
    sha256: 'a'.repeat(64),
    requires_reacceptance: true,
  };
  return {
    currentLegalQueryOptions: () => ({
      queryKey: ['account-overlays-legal-current'],
      queryFn: async () => [document],
    }),
    legalStatusQueryOptions: () => ({
      queryKey: ['account-overlays-legal-status'],
      queryFn: async () => ({
        documents: [
          {
            doc_type: 'terms',
            required_version: document.version,
            current_version: document.version,
            accepted_version: '2026-11-01',
            accepted_at: '2026-11-01T00:00:00Z',
            satisfied: false,
          },
        ],
        all_satisfied: false,
      }),
    }),
    legalDocumentQueryOptions: (type: string, version: string) => ({
      queryKey: ['account-overlays-legal-document', type, version],
      queryFn: async () => ({ ...document, content_md: '# Terms' }),
    }),
  };
});

afterEach(() => {
  cleanup();
  feedbackDialog.reset();
  resetLegalState();
});

it('renders each account overlay only while its store is set', async () => {
  render(QueryHarness, {
    props: {
      component: AccountOverlays as Component<object>,
      componentProps: {},
      client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    },
  });

  expect(screen.queryByRole('dialog')).toBeNull();

  markLegalReacceptanceRequired();
  const legalDialog = await screen.findByRole('dialog', { name: 'Review updated legal documents' });
  expect(screen.queryByRole('dialog', { name: 'Report a problem' })).toBeNull();

  feedbackDialog.open({ initialCategory: 'account' });
  const feedback = await screen.findByRole('dialog', { name: 'Report a problem' });
  expect(legalDialog).toBeTruthy();

  await fireEvent.click(within(feedback).getByRole('button', { name: 'Close' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Report a problem' })).toBeNull(),
  );
  expect(screen.getByRole('dialog', { name: 'Review updated legal documents' })).toBeTruthy();

  resetLegalState();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
