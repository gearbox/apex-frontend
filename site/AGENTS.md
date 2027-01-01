# Landing page — Agent Guide

`synthara.app`: one prerendered page that sends people to the app. Of the root `AGENTS.md`, only "Conventions & style", "Maintaining these docs" and "Never Apex in user-facing copy" apply here.

## Rules

- **Separate from the app.** Never import from the app's `src/`, and never let the app import from here. Shared: the lockfile, ESLint and Prettier config, and `brand/synthara`.
- **Prerendered.** All text and every link is in the HTML and works without JavaScript. Motion and sound come on top. Unknown URLs get a real 404; there is no SPA fallback.
- **Nothing foreign.** No request to another origin, no cookies, no analytics, no storage. The content security policy in `site/svelte.config.js` enforces it.
- **Copy** lives in `site/src/lib/content/en.ts`. A claim about the product must be true in production today or be marked "Coming soon". It must also agree with the published terms and privacy policy.
- **Styles** are scoped `<style>` blocks with the tokens from `site/src/app.css`. No Tailwind.
- **Motion** stops under `prefers-reduced-motion: reduce`, and everything shows in its final state.

## Map

- `site/src/lib/sections.ts`: the sections in order. The line, the music and the bar are keyed by it.
- `site/src/routes/+page.svelte`: composes the page; owns the typed line, the lyric picks and the player.
- `site/src/lib/page/`: the one frame loop (`pageClock.ts`, the only place that reads layout while scrolling is followed), play and stop (`player.svelte.ts`) and the found cats.
- `site/src/lib/components/`: the line, the cats, the tram, the bar, the sequencer (`mix/`) and one component per section (`sections/`).
- `site/src/lib/line/`: what the line draws (`art.ts`) and how it runs through a section (`route.ts`).
- `site/src/lib/scroll/progress.ts`: scroll maths, free of the DOM.
- `site/src/lib/mix/`: the toy sequencer. What each request changes (`arrangement.ts`) and what it draws (`lanes.ts`).
- `site/src/lib/audio/`: the `PageAudio` port, the arrangement per section (`scenes.ts`) and the player. In the `mix` section the visitor's mix plays instead (`partScene.ts`, `partClock.ts`).
- `brand/synthara/`, imported as `$brand`: the logo and the icons. `site/static/og.png`, the picture in link previews, is a screenshot of the first section: retake it when that section or the logo changes.
- `site/src/lib/siteConfig.ts`: addresses per environment, from `site/.env.production` and `site/.env.staging`.

## Commands

- `pnpm --filter synthara-site dev`; `pnpm --filter synthara-site verify` runs its whole gate.
- `pnpm lint`, `pnpm knip` and `pnpm format:check` at the root cover this package too.
- Deploy: `docs/deploy/products.md`.
