/** Which cats were found, by the section they live in. Kept until the page is left. */
import { SvelteSet } from 'svelte/reactivity';
import type { SectionId } from '../sections';

export type Cats = SvelteSet<SectionId>;

export const createCats = (): Cats => new SvelteSet<SectionId>();
