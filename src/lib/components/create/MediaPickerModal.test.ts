import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL } from '../../../mocks/config';
import MediaPickerModal from './MediaPickerModal.svelte';

afterEach(cleanup);

describe('MediaPickerModal audio exclusion', () => {
  it('does not offer audio or request an audio list when audio is among the model types', async () => {
    const requestedTypes: string[] = [];
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library`, ({ request }) => {
        requestedTypes.push(new URL(request.url).searchParams.get('media_type') ?? '');
        return HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null });
      }),
    );
    const onclose = () => {};
    const onselect = () => {};
    render(QueryHarness, {
      props: {
        component: MediaPickerModal as Component<object>,
        componentProps: {
          open: true,
          mediaTypes: ['image', 'audio'],
          onclose,
          onselect,
        },
        client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      },
    });

    await waitFor(() => expect(requestedTypes.length).toBeGreaterThan(0));
    expect(requestedTypes.every((type) => type === 'image')).toBe(true);
    expect(screen.queryByRole('button', { name: /audio/i })).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
