import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { AddAudioFlow, type AddAudioRequest } from '$lib/studio/addAudioFlow.svelte';
import * as m from '$paraglide/messages';
import UploadAudioTab from './UploadAudioTab.svelte';

afterEach(cleanup);

describe('UploadAudioTab', () => {
  it('keeps the plan and lyrics pair captured when the sheet opened', async () => {
    const flow = new AddAudioFlow();
    const onsubmit = vi.fn(async (_request: AddAudioRequest) => undefined);
    const client = new QueryClient();
    const component = UploadAudioTab as Component<object>;
    const initialLink = { planVersionId: 'plan-at-open', lyricsVersionId: null };
    const props = {
      flow,
      linkSnapshot: initialLink,
      planVersionNumber: 3,
      lyricsVersionNumber: null,
      defaultMakeCurrent: false,
      onsubmit,
      onretry: vi.fn(async () => undefined),
    };
    const view = render(QueryHarness, {
      props: { component, componentProps: props, client },
    });

    await view.rerender({
      component,
      componentProps: {
        ...props,
        linkSnapshot: { planVersionId: 'plan-after-open', lyricsVersionId: 'lyrics-after-open' },
        planVersionNumber: 4,
        lyricsVersionNumber: 2,
      },
      client,
    });
    const file = new File(['audio'], 'take.mp3', { type: 'audio/mpeg' });
    await fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));

    await waitFor(() => expect(onsubmit).toHaveBeenCalledOnce());
    expect(onsubmit.mock.calls[0][0]).toMatchObject({
      link: { planVersionId: 'plan-at-open', lyricsVersionId: null },
    });
    expect(view.container.querySelector('input[type="file"]')?.getAttribute('accept')).toContain(
      '.flac',
    );
    expect(view.container.querySelector('input[type="file"]')?.getAttribute('accept')).toContain(
      'audio/mpeg',
    );
    client.clear();
  });
});
