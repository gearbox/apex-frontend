import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { Writable } from 'svelte/store';
import { page } from '$app/stores';
import { currentUser } from '$lib/stores/auth';

const mounts = vi.hoisted(() => [] as string[]);
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  return { page: writable() };
});
vi.mock('$lib/stores/auth', async () => {
  const { writable } = await import('svelte/store');
  return { currentUser: writable() };
});
vi.mock('$lib/components/studio/timeline/TimelinePage.svelte', () => ({
  default: (_anchor: unknown, props: { userId: string; audioId: string }) => {
    mounts.push(`${props.userId}:${props.audioId}`);
  },
}));

import Page from './+page.svelte';

const open = (audioId: string) =>
  (page as unknown as Writable<unknown>).set({
    params: { projectId: 'project-a', trackId: 'track-a', audioId },
  });
const signIn = (id: string) => (currentUser as unknown as Writable<unknown>).set({ id });

afterEach(cleanup);

it('starts over for another audio version and another user', async () => {
  open('audio-a');
  signIn('user-a');
  render(Page);
  expect(mounts).toEqual(['user-a:audio-a']);

  // The same user object refreshed: the open editor must survive.
  signIn('user-a');
  await tick();
  expect(mounts).toHaveLength(1);

  open('audio-b');
  await tick();
  signIn('user-b');
  await tick();
  expect(mounts).toEqual(['user-a:audio-a', 'user-a:audio-b', 'user-b:audio-b']);
});
