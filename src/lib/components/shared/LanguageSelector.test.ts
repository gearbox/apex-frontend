import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { locale } from '$lib/stores/locale';
import LanguageSelector from './LanguageSelector.svelte';

beforeEach(() => locale.set('en'));
afterEach(() => {
  cleanup();
  locale.set('en');
});

it('labels the current language with its display name', () => {
  render(LanguageSelector);

  expect(screen.getByRole('button', { name: 'Language: English' })).toBeTruthy();
  expect(screen.getByText('English')).toBeTruthy();
});
