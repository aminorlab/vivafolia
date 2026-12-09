# Vivafolia v1

Festival and event guide for travellers. Read [BRIEF.md](BRIEF.md) first, then [docs/SPRINTS.md](docs/SPRINTS.md).

Astro + Cloudflare Workers, Vue islands, D1, R2, Analytics Engine. Node: use the version in `.nvmrc`.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # local settings (PRELAUNCH=false); this file is git-ignored
npm run db:migrate               # creates the tables and adds every country (hidden), in a local D1
npm run db:seed                  # sample data: local and staging only, never production
npm run db:seed:bulk             # optional: 82 more made-up "(sample)" listings, for testing a list of 100+
npm run dev                      # http://localhost:4321/health lists the live countries
```

Other commands: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (Vitest, runs in the Workers runtime), `npm run test:e2e` (Playwright, needs the local database migrated and seeded; run `npx playwright install chromium` once), `npm run test:prelaunch` (builds the Worker and checks that every route shows the launching soon page with an empty database).

If `npm install` fails on peer dependencies, check the versions in `package.json` before using `--force`.

## Deploying

Two Workers from this repo, each connected to its own Git branch in Workers Builds:

| | Staging | Production |
|---|---|---|
| Worker | `vivafolia-staging` | `vivafolia` |
| Branch | `main` | `production` |
| Build variable `CLOUDFLARE_ENV` | `staging` | not set |
| `PRELAUNCH` | `false` | `true` until launch day |
| D1 / R2 / dataset | `vivafolia-staging` / `vivafolia-images-staging` / `vivafolia_events_staging` | `vivafolia` / `vivafolia-images` / `vivafolia_events` |

Workers Builds settings (both Workers): root directory `/`, build command `npm run build`, deploy command `npx wrangler deploy` (no `--env` flag), build variable `NODE_VERSION`. Turn off non-production branch builds on the production Worker.

To release to production: merge `main` into `production` (you can tag that commit, e.g. `v0.1.0`).

### Prelaunch switch

`PRELAUNCH=true` makes every public route show the launching soon page; only `/admin/*` and `/api/admin/*` stay reachable, and Cloudflare Access covers those. On launch day set `PRELAUNCH` to `false` on the `vivafolia` Worker (Settings > Variables and Secrets) and redeploy. Dashboard edits are overwritten by the next deploy unless `wrangler.toml` matches, so also change the value in `wrangler.toml` on the `production` branch.

### One-time resources (run once each)

```bash
npx wrangler d1 create vivafolia            # paste the database_id into wrangler.toml (top level)
npx wrangler d1 create vivafolia-staging    # paste the database_id into wrangler.toml ([env.staging])
npx wrangler r2 bucket create vivafolia-images
npx wrangler r2 bucket create vivafolia-images-staging
```

### Database: staging

```bash
# Schema + every country (hidden)
npx wrangler d1 migrations apply vivafolia-staging --remote --env staging
# Sample data (staging only)
npx wrangler d1 execute vivafolia-staging --remote --env staging --file seed/sample_data.sql
# 82 more made-up "(sample)" listings, for the long-list test (staging only)
npx wrangler d1 execute vivafolia-staging --remote --env staging --file seed/sample_bulk.sql
# Remove them again
npx wrangler d1 execute vivafolia-staging --remote --env staging --command "DELETE FROM listings WHERE id LIKE 'sample-%'"
```

### Database: production

```bash
# Schema + every country (hidden). NEVER load seed/sample_data.sql or seed/sample_bulk.sql here.
npx wrangler d1 migrations apply vivafolia --remote
```

Migrations are never run by the build. Run them yourself after merging a story that adds a numbered file in `migrations/`, staging first. Never edit a migration that has been applied.
