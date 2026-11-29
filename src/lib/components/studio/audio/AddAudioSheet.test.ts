import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { makeAudioMediaObject } from '../../../../mocks/factories/media';
import { makeTrackAudio, makeTrackDetail } from '../../../../mocks/factories/studio';
import { AddAudioFlow } from '$lib/studio/addAudioFlow.svelte';
import * as m from '$paraglide/messages';

const mocks = vi.hoisted(() => ({
  uploadMedia: vi.fn(),
  attachAudio: vi.fn(),
  setCurrentAudio: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock('$lib/api/upload', () => ({ uploadMedia: mocks.uploadMedia }));
vi.mock('$lib/queries/studioTrackAudio', () => ({
  attachAudioMutationOptions: () => ({ mutationFn: mocks.attachAudio }),
  setCurrentAudioMutationOptions: () => ({ mutationFn: mocks.setCurrentAudio }),
}));
vi.mock('$lib/stores/toasts', () => ({ addToast: mocks.addToast }));

import AddAudioSheet from './AddAudioSheet.svelte';

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

function mount(
  options: {
    onclose?: () => void;
    onadded?: (audio: ReturnType<typeof makeTrackAudio>) => void;
  } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(QueryHarness, {
    props: {
      component: AddAudioSheet as Component<object>,
      componentProps: {
        trackId: 'track-a',
        projectId: 'project-a',
        track: makeTrackDetail(),
        flow: new AddAudioFlow(),
        onclose: options.onclose ?? vi.fn(),
        onadded: options.onadded ?? vi.fn(),
      },
      client,
    },
  });
  return { ...view, client };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => (resolve = yes));
  return { promise, resolve };
}

describe('AddAudioSheet', () => {
  it('keeps the typed label when the viewport changes', async () => {
    const { client, getByLabelText } = mount();
    const label = getByLabelText(m.studio_audio_label()) as HTMLInputElement;
    await fireEvent.input(label, { target: { value: 'Quiet bridge take' } });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 480 });
    await fireEvent(window, new Event('resize'));
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    await fireEvent(window, new Event('resize'));
    expect(label.value).toBe('Quiet bridge take');
    client.clear();
  });

  it('does not abort on close and only toasts after an upload finishes late', async () => {
    const upload = deferred<{
      id: string;
      filename: string;
      created_at: string;
      expires_at: string;
      media: ReturnType<typeof makeAudioMediaObject>;
    }>();
    let signal: AbortSignal | undefined;
    mocks.uploadMedia.mockImplementation((_file: File, options: { signal: AbortSignal }) => {
      signal = options.signal;
      return upload.promise;
    });
    mocks.attachAudio.mockResolvedValue(makeTrackAudio({ id: 'audio-late', version_number: 2 }));
    mocks.setCurrentAudio.mockResolvedValue(undefined);
    const onclose = vi.fn();
    const onadded = vi.fn();
    const view = mount({ onclose, onadded });

    await fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: { files: [new File(['bytes'], 'take.mp3', { type: 'audio/mpeg' })] },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_audio_add() }));
    await waitFor(() => expect(mocks.uploadMedia).toHaveBeenCalledOnce());
    expect(signal?.aborted).toBe(false);

    await fireEvent.click(screen.getByRole('button', { name: m.common_close() }));
    expect(onclose).toHaveBeenCalledOnce();
    view.unmount();
    expect(signal?.aborted).toBe(false);

    upload.resolve({
      id: 'upload-late',
      filename: 'take.mp3',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      media: makeAudioMediaObject('upload-late'),
    });
    await waitFor(() => expect(mocks.addToast).toHaveBeenCalledOnce());
    expect(mocks.attachAudio).toHaveBeenCalledOnce();
    expect(mocks.setCurrentAudio).toHaveBeenCalledOnce();
    expect(onadded).not.toHaveBeenCalled();
    expect(mocks.addToast.mock.calls[0][0]).toMatchObject({ type: 'success' });
    view.client.clear();
  });
});
