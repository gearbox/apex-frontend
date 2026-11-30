import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import NativeMediaRecoveryHarness from './testing/NativeMediaRecoveryHarness.svelte';
import { installMediaElementStubs } from './testing/mediaElementStubs';
import type { NativeMediaRecovery, NativeMediaRecoveryOptions } from './nativeMediaRecovery.svelte';
import {
  __noteContentCredentialsRecoveryForTesting,
  __resetContentCookieServiceForTesting,
} from '$lib/services/contentCookie';

const { recoverMock } = vi.hoisted(() => ({
  recoverMock: vi.fn(),
}));

vi.mock('./mediaErrorRecovery', () => ({ recoverFromMediaError: recoverMock }));

let restoreMediaStubs: () => void;

beforeAll(() => {
  restoreMediaStubs = installMediaElementStubs();
});

afterAll(() => restoreMediaStubs());

beforeEach(() => {
  __resetContentCookieServiceForTesting();
  recoverMock.mockReset();
});

function setNativeError(element: HTMLMediaElement, code: number | null): void {
  Object.defineProperty(element, 'error', {
    configurable: true,
    value: code === null ? null : ({ code } as MediaError),
  });
}

function protectedUrl(id: string): string {
  return `/v1/content/uploads/${id}`;
}

describe('native media credential recovery', () => {
  it('exposes options that accept native audio and video elements', () => {
    const options: NativeMediaRecoveryOptions = {
      element: () => document.createElement('audio'),
      src: () => protectedUrl('typed'),
      preload: () => 'metadata',
    };
    expect(options.element()?.tagName).toBe('AUDIO');
  });

  it('recovers at most once for a stable source URL', async () => {
    recoverMock.mockResolvedValue({ retry: false, failure: 'network' });
    let controller: NativeMediaRecovery | undefined;
    let element: HTMLAudioElement | undefined;
    render(NativeMediaRecoveryHarness, {
      props: {
        src: protectedUrl('one'),
        oncontroller: (value) => (controller = value),
        onelement: (value) => (element = value),
      },
    });
    await tick();
    setNativeError(element!, 4);
    await controller!.handleError();
    await controller!.handleError();
    expect(recoverMock).toHaveBeenCalledOnce();
    expect(controller!.state).toBe('permanent');
  });

  it('aborts a pending probe and resets state when the source changes', async () => {
    let finish!: (value: { retry: false; failure: 'network' }) => void;
    let requestSignal: AbortSignal | undefined;
    recoverMock.mockImplementation((_target, _error, options) => {
      requestSignal = options.signal;
      return new Promise((resolve) => (finish = resolve));
    });
    let controller: NativeMediaRecovery | undefined;
    let element: HTMLAudioElement | undefined;
    const view = render(NativeMediaRecoveryHarness, {
      props: {
        src: protectedUrl('one'),
        oncontroller: (value) => (controller = value),
        onelement: (value) => (element = value),
      },
    });
    await tick();
    setNativeError(element!, 2);
    const pending = controller!.handleError();
    expect(controller!.state).toBe('probing');
    await view.rerender({ src: protectedUrl('two') });
    await tick();
    expect(requestSignal?.aborted).toBe(true);
    expect(controller!.state).toBe('idle');
    finish({ retry: false, failure: 'network' });
    await pending;
    expect(controller!.state).toBe('idle');
  });

  it('reloads only a source waiting for recovered credentials', async () => {
    recoverMock.mockImplementation(async (_target, _error, options) => {
      options.onUnauthorized?.();
      return { retry: false, failure: 'authentication' };
    });
    let controller: NativeMediaRecovery | undefined;
    let element: HTMLAudioElement | undefined;
    render(NativeMediaRecoveryHarness, {
      props: {
        src: protectedUrl('waiting'),
        oncontroller: (value) => (controller = value),
        onelement: (value) => (element = value),
      },
    });
    await tick();
    setNativeError(element!, 2);
    await controller!.handleError();
    expect(controller!.state).toBe('waiting-for-content-credentials');
    const load = vi.spyOn(element!, 'load').mockImplementation(() => undefined);
    __noteContentCredentialsRecoveryForTesting();
    await tick();
    expect(load).toHaveBeenCalledOnce();
  });

  it('retries an idle preload-none source, but leaves other idle sources alone', async () => {
    let element: HTMLAudioElement | undefined;
    const loadSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => undefined);
    const view = render(NativeMediaRecoveryHarness, {
      props: {
        src: protectedUrl('lazy'),
        preload: 'none',
        onelement: (value) => (element = value),
      },
    });
    await tick();
    Object.defineProperty(element!, 'readyState', { configurable: true, value: 0 });
    Object.defineProperty(element!, 'networkState', { configurable: true, value: 0 });
    __noteContentCredentialsRecoveryForTesting();
    await tick();
    expect(loadSpy).toHaveBeenCalledOnce();

    loadSpy.mockClear();
    await view.rerender({ src: protectedUrl('metadata'), preload: 'metadata' });
    await tick();
    __noteContentCredentialsRecoveryForTesting();
    await tick();
    expect(loadSpy).not.toHaveBeenCalled();
    loadSpy.mockRestore();
  });
});
