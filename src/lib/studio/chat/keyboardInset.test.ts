import { afterEach, describe, expect, it, vi } from 'vitest';
import { keyboardInset } from './keyboardInset';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('keyboardInset', () => {
  it('tracks the visual viewport while focused and removes the inset on blur and destroy', () => {
    const previousViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const previousHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');
    const viewport = new EventTarget() as EventTarget & { height: number; offsetTop: number };
    viewport.height = 500;
    viewport.offsetTop = 20;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

    const container = document.createElement('div');
    const textarea = document.createElement('textarea');
    container.append(textarea);
    const action = keyboardInset(container);
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(container.style.getPropertyValue('--keyboard-inset')).toBe('280px');

    viewport.height = 760;
    viewport.dispatchEvent(new Event('resize'));
    expect(container.style.getPropertyValue('--keyboard-inset')).toBe('20px');

    textarea.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(container.style.getPropertyValue('--keyboard-inset')).toBe('0px');
    action.destroy();
    expect(container.style.getPropertyValue('--keyboard-inset')).toBe('');

    if (previousViewport) Object.defineProperty(window, 'visualViewport', previousViewport);
    else Reflect.deleteProperty(window, 'visualViewport');
    if (previousHeight) Object.defineProperty(window, 'innerHeight', previousHeight);
  });
});
