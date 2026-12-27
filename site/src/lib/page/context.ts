/** What `+page.svelte` owns and every section uses. */
import { createContext } from 'svelte';
import type { Cats } from './cats.svelte';
import type { Clock } from './pageClock';
import type { Player } from './player.svelte';

export interface Page {
  readonly clock: Clock;
  readonly player: Player;
  readonly cats: Cats;
}

export const [usePage, providePage] = createContext<Page>();
