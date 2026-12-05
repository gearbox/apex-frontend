import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { delay, http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import * as m from '$paraglide/messages';
import SunoVoicePicker from './SunoVoicePicker.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.useRealTimers();
});

function mount(
  voices = [
    { id: 'voice-1', name: 'Nightglass', image_url: null, is_owned: true },
    { id: 'voice-2', name: 'Echo', image_url: null, is_owned: true },
    { id: 'bad id!', name: 'Unusable', image_url: null, is_owned: false },
  ],
  options: { delayLoved?: boolean; nextPageFailsOnce?: boolean } = {},
) {
  const requests: URL[] = [];
  let nextPageFailures = 0;
  server.use(
    http.get(`${BASE}/v1/integrations/suno/voices`, async ({ request }) => {
      const url = new URL(request.url);
      requests.push(url);
      const collection = url.searchParams.get('collection');
      const query = url.searchParams.get('query')?.toLocaleLowerCase();
      if (options.delayLoved && collection === 'loved') await delay(120);
      if (
        options.nextPageFailsOnce &&
        url.searchParams.get('cursor') === 'next' &&
        nextPageFailures++ < 2
      ) {
        return HttpResponse.json(
          { error: 'suno_unavailable', message: 'Unavailable', status_code: 500 },
          { status: 500 },
        );
      }
      const all =
        collection === 'loved'
          ? [{ id: 'loved-1', name: 'Loved voice', image_url: null, is_owned: false }]
          : voices;
      const filtered = query
        ? all.filter(
            (voice) => voice.id === query || voice.name.toLocaleLowerCase().includes(query),
          )
        : all;
      const cursor = url.searchParams.get('cursor');
      const start = cursor === 'next' ? 2 : 0;
      return HttpResponse.json({
        items: filtered.slice(start, start + 2),
        next_cursor: start === 0 && filtered.length > 2 ? 'next' : null,
      });
    }),
  );
  const onselect = vi.fn();
  const oncancel = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(QueryHarness, {
    props: {
      component: SunoVoicePicker as Component<object>,
      componentProps: { selectedId: 'voice-2', artistVoiceId: 'voice-1', onselect, oncancel },
      client,
    },
  });
  return { ...view, client, onselect, oncancel, requests };
}

describe('SunoVoicePicker', () => {
  it('focuses search and lists selection, artist and creator badges', async () => {
    const { client } = mount();
    expect(screen.getByRole('group', { name: m.suno_voice_picker_collections() })).toBeTruthy();
    const search = screen.getByRole('searchbox', { name: m.suno_voice_picker_search() });
    await waitFor(() => expect(document.activeElement).toBe(search));
    await screen.findByRole('button', { name: /Nightglass/ });
    expect(screen.getByText(m.suno_voice_picker_artist_badge())).toBeTruthy();
    expect(screen.getByText(m.suno_voice_picker_selected_badge())).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.suno_voice_picker_show_more() }));
    expect(
      ((await screen.findByRole('button', { name: /Unusable/ })) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(m.suno_voice_picker_unusable())).toBeTruthy();
    client.clear();
  });

  it('switches collection without clearing search and debounces the search query', async () => {
    const { client, requests } = mount();
    const search = screen.getByRole('searchbox', { name: m.suno_voice_picker_search() });
    await fireEvent.input(search, { target: { value: '  Night  ' } });
    await fireEvent.click(screen.getByRole('button', { name: m.suno_voice_picker_loved() }));
    expect((search as HTMLInputElement).value).toBe('  Night  ');
    await waitFor(() =>
      expect(requests.some((url) => url.searchParams.get('query') === 'Night')).toBe(true),
    );
    await screen.findByText(m.suno_voice_picker_no_matches({ query: 'Night' }));
    expect(requests.filter((url) => url.searchParams.get('query') === 'Night')).toHaveLength(1);
    expect(requests.some((url) => url.searchParams.get('collection') === 'loved')).toBe(true);
    client.clear();
  });

  it('loads the next page with Show more', async () => {
    const { client, requests } = mount();
    await screen.findByRole('button', { name: /Nightglass/ });
    await fireEvent.click(screen.getByRole('button', { name: m.suno_voice_picker_show_more() }));
    await screen.findByRole('button', { name: /Unusable/ });
    expect(requests.some((url) => url.searchParams.get('cursor') === 'next')).toBe(true);
    client.clear();
  });

  it('Escape cancels only the picker', async () => {
    const { client, oncancel } = mount();
    const search = await screen.findByRole('searchbox', { name: m.suno_voice_picker_search() });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    search.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(oncancel).toHaveBeenCalledOnce();
    expect(screen.getByRole('region', { name: m.suno_voice_picker_title() })).toBeTruthy();
    client.clear();
  });

  it('next page error keeps voices', async () => {
    const { client } = mount(undefined, { nextPageFailsOnce: true });
    await screen.findByRole('button', { name: /Nightglass/ });
    await fireEvent.click(screen.getByRole('button', { name: m.suno_voice_picker_show_more() }));

    const notice = await screen.findByRole('status', {}, { timeout: 3000 });
    expect(notice.textContent).toContain(m.suno_voice_picker_refresh_error());
    expect(screen.getByRole('button', { name: /Nightglass/ })).toBeTruthy();
    await fireEvent.click(within(notice).getByRole('button', { name: m.common_retry() }));
    await screen.findByRole('button', { name: /Unusable/ });
    expect(screen.getByRole('button', { name: /Nightglass/ })).toBeTruthy();
    client.clear();
  });

  it("switching collection disables the previous collection's voices until the new page arrives", async () => {
    const { client } = mount(undefined, { delayLoved: true });
    const oldVoice = (await screen.findByRole('button', {
      name: /Nightglass/,
    })) as HTMLButtonElement;
    await fireEvent.click(screen.getByRole('button', { name: m.suno_voice_picker_loved() }));

    const list = screen.getByRole('list', { name: m.suno_voice_picker_results() });
    await waitFor(() => expect(list.getAttribute('aria-busy')).toBe('true'));
    expect(oldVoice.disabled).toBe(true);
    await screen.findByRole('button', { name: /Loved voice/ });
    await waitFor(() => expect(list.getAttribute('aria-busy')).toBeNull());
    expect(
      (screen.getByRole('button', { name: /Loved voice/ }) as HTMLButtonElement).disabled,
    ).toBe(false);
    client.clear();
  });
});
