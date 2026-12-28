# Product deployments

Each product requires its own build and worker. Always run that product's build immediately before its deploy so the worker receives the matching assets and identity.

For Synthara staging:

```sh
pnpm build:synthara && npx wrangler deploy --env synthara
```

For Vex:

```sh
pnpm build:vex && npx wrangler deploy
```

To confirm that the Synthara environment inherits the top-level `assets` configuration, run:

```sh
npx wrangler deploy --env synthara --dry-run
```

For Cloudflare Workers Builds, set `VITE_PRODUCT_ID` and `VITE_API_BASE_URL` separately for each staging worker. Production needs neither, see below.

Wrangler is pinned in `package.json`, so `npx wrangler` runs the same version here, in CI and in Workers Builds. Run it from the repo root after `pnpm install`. CI dry-runs both production deploys, so an update that no longer accepts them fails before it is merged.

## Production

Production serves Synthara only. Two Workers deploy from the `production` branch:

| | App | Landing page |
| --- | --- | --- |
| Worker | `apex-synthara` | `synthara-site` |
| Address | `studio.synthara.app` | `synthara.app` |
| Build command | `pnpm build:synthara:production` | `pnpm --filter synthara-site build` |
| Deploy command | `npx wrangler deploy --env synthara-production` | `npx wrangler deploy --config site/wrangler.jsonc --env production` |
| Build watch paths | include `*`, exclude `site/*` | include `site/*`, `brand/synthara/*`, `pnpm-lock.yaml` |

For both, in Workers Builds: production branch `production`, root directory `/`, builds for other branches off, and `NODE_VERSION` and `PNPM_VERSION` from `docs/cloudflare-pages-build.md`. Set no `VITE_*` variable. The addresses are in the repository, and `build:synthara:production` fails if the bundle holds another API address, lacks the texts of a language or loads fonts from Google.

A manual deploy uses the same commands. Set the commit for the app's build, or `/app-version.json` says `dev`:

```sh
WORKERS_CI_COMMIT_SHA=$(git rev-parse HEAD) pnpm build:synthara:production
```

### Release

`production` only ever moves forward to a commit of `main` whose `verify` check is green. Never merge into it and never commit to it. If the release needs a new API, deploy the backend first.

```sh
git fetch origin
git log --oneline origin/production..origin/main      # what will go live
git push origin <commit of main>:refs/heads/production
```

Git refuses the push if it isn't a fast-forward. Then check `/app-version.json` on `studio.synthara.app` for the released commit.

### Roll back

Roll back the Worker first, then the code:

1. `npx wrangler rollback --env synthara-production`, or for the landing page `npx wrangler rollback --config site/wrangler.jsonc --env production`. It takes effect at once.
2. Revert the change on `main` and release again. Until then, any push to `production` puts the broken version back.

## Landing page (`site/`)

`synthara.app` is its own Worker with its own build. Run both commands from the repo root, always as a pair. Staging deploys to the `synthara-site-staging` address on workers.dev, isn't indexed, and links to `staging.synthara.app`:

```sh
pnpm --filter synthara-site build:staging && npx wrangler deploy --config site/wrangler.jsonc --env=""
```

Settings of the staging Worker in Workers Builds:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `/` (the lockfile is there) |
| Build command | `pnpm --filter synthara-site build:staging` |
| Deploy command | `npx wrangler deploy --config site/wrangler.jsonc --env=""` |
| Preview command | `npx wrangler preview --config site/wrangler.jsonc --env=""` |
| Build watch paths | include `site/*`, `brand/synthara/*`, `pnpm-lock.yaml` |

Every command needs `--config`. Without it, Wrangler reads the app's `wrangler.jsonc` and fails because `build` doesn't exist. The default preview command, `npx wrangler preview`, has no `--config`. The app's staging Workers exclude `site/*`.
