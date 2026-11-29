import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ContextMenuTestHarness from './ContextMenuTestHarness.svelte';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ContextMenu', () => {
  it('children receive a trigger that toggles the menu and returns focus', async () => {
    const { getByRole } = render(ContextMenuTestHarness);
    const trigger = getByRole('button', { name: 'Open actions' });

    await fireEvent.click(trigger);
    const archive = await screen.findByRole('menuitem', { name: 'Archive' });
    await waitFor(() => expect(document.activeElement).toBe(archive));
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    await fireEvent.click(archive);
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(screen.getByText('Action completed')).toBeTruthy();

    await fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).toBeTruthy();
    await fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('flips above the trigger when the menu would overflow the viewport bottom', async () => {
    const previousHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if ((this as HTMLElement).getAttribute('role') === 'menu') {
        return {
          left: 100,
          right: 240,
          top: 440,
          bottom: 520,
          width: 140,
          height: 80,
          x: 100,
          y: 440,
          toJSON: () => ({}),
        };
      }
      if ((this as HTMLElement).getAttribute('aria-label') === 'Open actions') {
        return {
          left: 20,
          right: 180,
          top: 420,
          bottom: 450,
          width: 160,
          height: 30,
          x: 20,
          y: 420,
          toJSON: () => ({}),
        };
      }
      return new DOMRect();
    });

    const { getByRole } = render(ContextMenuTestHarness);
    await fireEvent.click(getByRole('button', { name: 'Open actions' }));
    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(menu.getAttribute('style')).toContain('top: 340px'));

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: previousHeight });
  });

  it('shifts left when the menu would overflow the right edge', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 480 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if ((this as HTMLElement).getAttribute('role') === 'menu') {
        return {
          left: 300,
          right: 500,
          top: 100,
          bottom: 200,
          width: 200,
          height: 100,
          x: 300,
          y: 100,
          toJSON: () => ({}),
        };
      }
      if ((this as HTMLElement).getAttribute('aria-label') === 'Open actions') {
        return {
          left: 200,
          right: 310,
          top: 50,
          bottom: 70,
          width: 110,
          height: 20,
          x: 200,
          y: 50,
          toJSON: () => ({}),
        };
      }
      return new DOMRect();
    });

    const { getByRole } = render(ContextMenuTestHarness);
    await fireEvent.click(getByRole('button', { name: 'Open actions' }));
    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(menu.getAttribute('style')).toContain('left: 272px'));

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
  });

  it('renders a hint as the item description', async () => {
    const { getByRole } = render(ContextMenuTestHarness);
    await fireEvent.click(getByRole('button', { name: 'Open actions' }));
    const item = await screen.findByRole('menuitem', { name: 'Archive' });
    const descriptionId = item.getAttribute('aria-describedby');
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)?.textContent).toBe(
      'Moves this item to archived content.',
    );
  });
});
