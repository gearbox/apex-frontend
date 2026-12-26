import { describe, expect, it } from 'vitest';
import { shortcutLetter } from './shortcuts';

const press = (init: KeyboardEventInit) => shortcutLetter(new KeyboardEvent('keydown', init));

describe('shortcutLetter', () => {
  it.each([
    ['QWERTY', { key: 'z', code: 'KeyZ', ctrlKey: true }, 'z'],
    ['QWERTZ, where Z is on the Y key', { key: 'z', code: 'KeyY', ctrlKey: true }, 'z'],
    ['Russian', { key: 'я', code: 'KeyZ', ctrlKey: true }, 'z'],
    ['Serbian Cyrillic', { key: 'с', code: 'KeyS', metaKey: true }, 's'],
    ['Caps Lock', { key: 'S', code: 'KeyS', ctrlKey: true }, 's'],
    ['Shift', { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true }, null],
    ['Alt', { key: 's', code: 'KeyS', ctrlKey: true, altKey: true }, null],
    ['no modifier', { key: 's', code: 'KeyS' }, null],
    ['not a letter', { key: 'Enter', code: 'Enter', ctrlKey: true }, null],
  ] as const)('%s', (_name, init, expected) => {
    expect(press(init)).toBe(expected);
  });
});
