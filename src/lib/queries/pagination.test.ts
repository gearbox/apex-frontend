import { expect, it } from 'vitest';
import { autoPagingBlocked } from './pagination';

const ready = { hasNextPage: true, isFetchingNextPage: false, isFetchNextPageError: false };

it.each([
  ['a next page is ready', ready, false],
  ['there is no next page', { ...ready, hasNextPage: false }, true],
  ['a page is loading', { ...ready, isFetchingNextPage: true }, true],
  ['the last page failed', { ...ready, isFetchNextPageError: true }, true],
])('when %s', (_, state, blocked) => {
  expect(autoPagingBlocked(state)).toBe(blocked);
});
