import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { locale } from '$lib/stores/locale';
import LanguageSelector from './LanguageSelector.svelte';

beforeEach(() => locale.set('en'));
afterEach(() => {
  cleanup();
  locale.set('en');
});

it('R5 shows the uppercase language code and keeps the display name in its accessible label', () => {
  render(LanguageSelector);

  expect(screen.getByRole('button', { name: 'Language: EN, English' })).toBeTruthy();
  expect(screen.getByText('EN')).toBeTruthy();
});
