import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import TapButton from './TapButton.svelte';

describe('TapButton', () => {
  it('counts pointer down once, even when the browser also clicks on release', async () => {
    const ontap = vi.fn();
    render(TapButton, { props: { label: 'Tap along', ontap } });
    const button = screen.getByRole('button', { name: 'Tap along' });
    await fireEvent.pointerDown(button, { isPrimary: true, button: 0 });
    await fireEvent.click(button, { detail: 1 });
    expect(ontap).toHaveBeenCalledOnce();
  });

  it('counts one activation for a held key and a screen reader click', async () => {
    const ontap = vi.fn();
    render(TapButton, { props: { label: 'Tap along', ontap } });
    const button = screen.getByRole('button', { name: 'Tap along' });
    await fireEvent.keyDown(button, { key: 'Enter', repeat: false });
    await fireEvent.keyDown(button, { key: 'Enter', repeat: true });
    expect(ontap).toHaveBeenCalledOnce();
    await fireEvent.click(button, { detail: 0 });
    expect(ontap).toHaveBeenCalledTimes(2);
  });
});
