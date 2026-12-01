import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import SheetTestHost from './SheetTestHost.svelte';
import SheetKeyboardTestHost from './SheetKeyboardTestHost.svelte';

afterEach(cleanup);

describe('Sheet', () => {
  it('moves focus in, closes on Escape, returns focus, and traps Tab at both ends', async () => {
    render(SheetTestHost);
    const opener = screen.getByRole('button', { name: 'Open sheet' });
    opener.focus();
    await fireEvent.click(opener);

    const first = screen.getByRole('button', { name: 'First' });
    const last = screen.getByRole('button', { name: 'Last' });
    expect(document.activeElement).toBe(first);

    last.focus();
    await fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    await fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    await fireEvent.keyDown(last, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves Tab and Escape from a nested native dialog to that dialog', () => {
    const onclose = vi.fn();
    render(SheetKeyboardTestHost, { props: { variant: 'nested', onclose } });
    const nestedLast = screen.getByRole('button', { name: 'Nested last' });
    nestedLast.focus();

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    nestedLast.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(nestedLast);

    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    nestedLast.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    expect(onclose).not.toHaveBeenCalled();
  });

  it('keeps hidden controls out of the focus trap', () => {
    const onclose = vi.fn();
    render(SheetKeyboardTestHost, { props: { variant: 'hidden', onclose } });
    const visible = screen.getByRole('button', { name: 'Visible control' });
    visible.focus();

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    visible.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(visible);

    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    visible.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(visible);
  });
});
