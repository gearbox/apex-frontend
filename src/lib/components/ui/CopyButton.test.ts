import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { copyText } from '$lib/utils/clipboard';
import CopyButton from './CopyButton.svelte';

vi.mock('$lib/utils/clipboard', () => ({ copyText: vi.fn() }));

const mockCopyText = vi.mocked(copyText);

beforeEach(() => {
  mockCopyText.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('R3 CopyButton', () => {
  it('shows a check and announces Copied for two seconds, then reverts', async () => {
    vi.useFakeTimers();
    mockCopyText.mockResolvedValue(true);
    render(CopyButton, {
      props: { text: 'https://example.test/mcp', label: 'Copy address', copiedLabel: 'Copied' },
    });

    const button = screen.getByRole('button', { name: 'Copy address' });
    await fireEvent.click(button);
    expect((await screen.findByRole('status')).textContent).toContain('Copied');
    expect(button.textContent).toContain('Copied');
    expect(button.querySelector('svg')).toBeTruthy();

    await vi.advanceTimersByTimeAsync(1_999);
    expect(button.textContent).toContain('Copied');
    await vi.advanceTimersByTimeAsync(1);
    expect(button.textContent).toContain('Copy address');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('restarts the two-second feedback timer when clicked again', async () => {
    vi.useFakeTimers();
    mockCopyText.mockResolvedValue(true);
    render(CopyButton, {
      props: { text: 'address', label: 'Copy', copiedLabel: 'Copied' },
    });
    const button = screen.getByRole('button', { name: 'Copy' });

    await fireEvent.click(button);
    await screen.findByRole('status');
    await vi.advanceTimersByTimeAsync(1_500);
    await fireEvent.click(button);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(button.textContent).toContain('Copied');
    await vi.advanceTimersByTimeAsync(500);
    expect(button.textContent).toContain('Copy');
    expect(mockCopyText).toHaveBeenCalledTimes(2);
  });

  it('shows and announces visible failure feedback and invokes the failure callback', async () => {
    mockCopyText.mockResolvedValue(false);
    const onFailure = vi.fn();
    render(CopyButton, {
      props: {
        text: 'address',
        label: 'Copy',
        failedLabel: 'Select the address and copy it manually.',
        onFailure,
      },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect((await screen.findByRole('status')).textContent).toContain(
      'Select the address and copy it manually.',
    );
    expect(
      screen.getByText('Select the address and copy it manually.', {
        selector: '[data-copy-failure]',
      }),
    ).toBeTruthy();
    expect(onFailure).toHaveBeenCalledOnce();
  });

  it('copies the text value captured at click time if the prop changes while copy is pending', async () => {
    let resolveCopy!: (copied: boolean) => void;
    mockCopyText.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveCopy = resolve;
      }),
    );
    const view = render(CopyButton, {
      props: { text: 'original address', label: 'Copy' },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    view.rerender({ text: 'updated address' });
    expect(mockCopyText).toHaveBeenCalledWith('original address');
    resolveCopy(true);
    expect(await screen.findByRole('status')).toBeTruthy();
  });

  it('ignores a copy result that resolves after the button is destroyed', async () => {
    vi.useFakeTimers();
    let resolveCopy!: (copied: boolean) => void;
    mockCopyText.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveCopy = resolve;
      }),
    );
    const onFailure = vi.fn();
    const view = render(CopyButton, {
      props: { text: 'address', label: 'Copy', onFailure },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    view.unmount();
    resolveCopy(true);
    await Promise.resolve();

    expect(vi.getTimerCount()).toBe(0);
    expect(onFailure).not.toHaveBeenCalled();
  });
});
