import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import SunoOptionsFields from './SunoOptionsFields.svelte';
import { EMPTY_SUNO_OPTIONS, type SunoOptions } from '$lib/studio/sunoOptions';
import * as m from '$paraglide/messages';

afterEach(cleanup);

it('disables singer choices for an instrumental plan and lets the user clear a saved singer', async () => {
  const value: SunoOptions = { ...EMPTY_SUNO_OPTIONS, vocalGender: 'male' };
  render(SunoOptionsFields, { props: { value, idPrefix: 'test', instrumental: true } });

  expect(screen.getByRole('radio', { name: m.suno_generate_male() }).hasAttribute('disabled')).toBe(
    true,
  );
  await fireEvent.click(screen.getByRole('button', { name: m.suno_options_clear_singer() }));
  expect(value.vocalGender).toBeNull();
});

it('reports an invalid model', () => {
  const value: SunoOptions = { ...EMPTY_SUNO_OPTIONS, model: 'Bad Model' };
  render(SunoOptionsFields, { props: { value, idPrefix: 'test', instrumental: false } });

  expect(
    screen.getByRole('textbox', { name: m.suno_options_model() }).getAttribute('aria-invalid'),
  ).toBe('true');
  expect(screen.getByText(m.suno_options_invalid_model())).toBeTruthy();
});
