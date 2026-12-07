import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import SunoControlsFields from './SunoControlsFields.svelte';
import type { SunoControlValues } from '$lib/studio/sunoOptions';
import * as m from '$paraglide/messages';

afterEach(cleanup);

it('clearing Set makes a control null and reports slider values accessibly', async () => {
  const value: SunoControlValues = { weirdness: 0.63, styleInfluence: null, variety: null };
  render(SunoControlsFields, { props: { value, idPrefix: 'test', advancedAllowed: true } });

  const range = screen.getByRole('slider', { name: m.suno_options_weirdness() });
  expect(range.getAttribute('aria-valuetext')).toBe('63%');
  await fireEvent.click(
    screen.getByRole('checkbox', { name: `${m.suno_options_set()} ${m.suno_options_weirdness()}` }),
  );
  expect(value.weirdness).toBeNull();
});

it('keeps gated values, disables the sliders, and describes why', () => {
  const value: SunoControlValues = { weirdness: 0.63, styleInfluence: 0.86, variety: 1 };
  render(SunoControlsFields, { props: { value, idPrefix: 'test', advancedAllowed: false } });

  const range = screen.getByRole('slider', { name: m.suno_options_weirdness() });
  expect(range.hasAttribute('disabled')).toBe(true);
  expect(range.getAttribute('aria-valuetext')).toBe('63%');
  expect(range.getAttribute('aria-describedby')).toBe('test-not-on-plan');
  expect(screen.getByText(m.suno_option_not_on_plan())).toBeTruthy();
  expect(value).toEqual({ weirdness: 0.63, styleInfluence: 0.86, variety: 1 });
});

it('calls onedit for user changes but not when props are first read', async () => {
  const value: SunoControlValues = { weirdness: 0.63, styleInfluence: null, variety: null };
  const onedit = vi.fn();
  render(SunoControlsFields, {
    props: { value, idPrefix: 'test', advancedAllowed: true, onedit },
  });
  expect(onedit).not.toHaveBeenCalled();

  await fireEvent.input(screen.getByRole('slider', { name: m.suno_options_weirdness() }), {
    target: { value: '64' },
  });
  expect(value.weirdness).toBe(0.64);
  expect(onedit).toHaveBeenCalledTimes(1);
});
