# Vivafolia v1

Festival and event guide for travellers. Read [BRIEF.md](BRIEF.md) first, then [docs/SPRINTS.md](docs/SPRINTS.md).

Astro + Cloudflare Workers, Vue islands, D1, R2, Analytics Engine. Node: use the version in `.nvmrc`.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # local settings (PRELAUNCH=false, ACCESS_DEV_EMAIL for the admin); git-ignored
npm run db:migrate               # creates the tables and adds every country (hidden), in a local D1
npm run db:seed                  # sample data: local and staging only, never production
npm run db:seed:bulk             # optional: 82 more made-up "(sample)" listings, for testing a list of 100+
npm run db:clear-samples         # removes them again, with everything linked to them (local; refuses production)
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
# Remove them again, with everything linked to them (refuses production)
npm run db:clear-samples:staging
```

### Database: production

```bash
# Schema + every country (hidden). NEVER load seed/sample_data.sql or seed/sample_bulk.sql here.
npx wrangler d1 migrations apply vivafolia --remote
```

### Admin sign-in (Cloudflare Access)

Cloudflare Access stops strangers at `/admin` and `/api/admin`; the Worker then checks the token Access adds and that the email is in `team_members` (401 without a valid token, 403 if the email is not on the team). Two settings tell it which Access applications to trust. Both are secrets, set once per Worker, and neither is in `wrangler.toml`:

| Secret | What it is |
|---|---|
| `ACCESS_TEAM_DOMAIN` | your Zero Trust team domain, e.g. `myteam.cloudflareaccess.com` (just `myteam` also works) |
| `ACCESS_AUD` | the AUD tag of every Access application that can reach this Worker, **comma-separated** (staging has more than one: the staging site and the Worker's own addresses; production has one) |

Without them the admin refuses everyone (503, "Admin sign-in is not set up"). Each command asks for the value:

```bash
# Staging
npx wrangler secret put ACCESS_TEAM_DOMAIN --env staging
npx wrangler secret put ACCESS_AUD --env staging
# Production
npx wrangler secret put ACCESS_TEAM_DOMAIN
npx wrangler secret put ACCESS_AUD
```

Who may use the admin is the `team_members` table. `seed/sample_data.sql` already adds the two owners on staging; production starts empty, so add them once (staging can use the same command for another person):

```bash
# Production
npx wrangler d1 execute vivafolia --remote --command "INSERT INTO team_members (email, role, invited_by, created_at) VALUES ('aminorlab@gmail.com', 'owner', 'setup', strftime('%Y-%m-%dT%H:%M:%SZ','now')), ('hello@vivafolia.com', 'owner', 'setup', strftime('%Y-%m-%dT%H:%M:%SZ','now'))"
# Staging (only if the sample data did not add them)
npx wrangler d1 execute vivafolia-staging --remote --env staging --command "INSERT OR IGNORE INTO team_members (email, role, invited_by, created_at) VALUES ('aminorlab@gmail.com', 'owner', 'setup', strftime('%Y-%m-%dT%H:%M:%SZ','now')), ('hello@vivafolia.com', 'owner', 'setup', strftime('%Y-%m-%dT%H:%M:%SZ','now'))"
```

Locally there is no Access, so `.dev.vars` has `ACCESS_DEV_EMAIL=hello@vivafolia.com` (a member of the sample team): the admin treats you as that person. It is only read for requests to `localhost` that did not come through Cloudflare, so it does nothing on a deployed Worker even if it is set there by mistake. Never add it to `wrangler.toml` or the dashboard.

### Counting your own visits on staging

The visit counter normally ignores signed-in team members. Everyone on staging is signed in through Access, so staging has `COUNT_TEAM = "true"` under `[env.staging.vars]` in `wrangler.toml`: team visits are counted there, and staging's numbers are test data for reviewing the dashboard, Insights and reports. **This is staging only.** Production must never have it, and a test fails if `COUNT_TEAM` appears anywhere in `wrangler.toml` except `[env.staging.vars]`.

If counting seems off in your own browser, `nostats` may be set. Open the staging site with `?stats` once to clear it. (The admin's "View site" link adds `?nostats`, so it switches counting off again.)

### Cache purge (optional)

When a listing is published, changed or taken down, the pages that show it are purged from Cloudflare's cache by address, so the change is visible at once. Without this the site still updates by itself within 5 minutes, and saving never fails because of it. Two settings turn it on:

| Setting | What it is |
|---|---|
| `CF_PURGE_TOKEN` | a Cloudflare API token with only **Zone > Cache Purge** for vivafolia.com (a secret) |
| `CF_ZONE_ID` | the vivafolia.com zone ID (from the zone's Overview page) |

```bash
# Staging
npx wrangler secret put CF_PURGE_TOKEN --env staging
npx wrangler secret put CF_ZONE_ID --env staging
# Production
npx wrangler secret put CF_PURGE_TOKEN
npx wrangler secret put CF_ZONE_ID
```

It only acts on addresses under vivafolia.com, so it does nothing locally.

### IndexNow (search engines)

When a listing or country is published, changed or taken down, the live site tells Bing, Naver, Yandex and other IndexNow search engines about the changed pages, so they don't wait to come back. Google doesn't use IndexNow; it reads the sitemap. Nothing to set up: the key is in `wrangler.toml` (`INDEXNOW_KEY`, public by design) and is served at `/indexnow.txt` so the engines can check it. It only sends from vivafolia.com, only after launch (`PRELAUNCH` false), never for drafts, and a failure never stops a save.

### Visit counts (nightly rollup)

Visits are written to Cloudflare Analytics Engine as they happen. Every night at 00:30 UTC the Worker reads yesterday (and the day before, in case a night was missed) and writes the totals to the database; the report and the admin read only those totals. Running a day twice never doubles a number. Without the two settings below nothing is rolled up, and the site works as normal.

| Setting | What it is |
|---|---|
| `CF_ACCOUNT_ID` | your Cloudflare account ID (Workers & Pages overview, right-hand side) |
| `CF_STATS_TOKEN` | an API token with only **Account > Account Analytics > Read** (a secret) |

`STATS_DATASET` is already set in `wrangler.toml` for each environment (`vivafolia_events`, and `vivafolia_events_staging` on staging).

```bash
# Staging
npx wrangler secret put CF_ACCOUNT_ID --env staging
npx wrangler secret put CF_STATS_TOKEN --env staging
# Production
npx wrangler secret put CF_ACCOUNT_ID
npx wrangler secret put CF_STATS_TOKEN
```

To check it on staging the morning after a visit: Cloudflare > Workers & Pages > vivafolia-staging > Logs shows "Stats rollup" lines only if something failed, and the `stats_daily` table (D1 > vivafolia-staging > Tables) has yesterday's rows.

### Spam check on /contact (Turnstile)

The five forms on `/contact` are protected by Cloudflare Turnstile. Nothing is saved unless the Worker confirms the check with Cloudflare, so without the secret the form says sending is switched off.

| Setting | What it is |
|---|---|
| `TURNSTILE_SITE_KEY` | the public key, a plain variable in `wrangler.toml` (`[vars]` for production, `[env.staging.vars]` for staging) |
| `TURNSTILE_SECRET` | the secret key (a Wrangler secret) |

Create a widget at Cloudflare dashboard > Turnstile (hostnames: vivafolia.com and staging.vivafolia.com), put its site key in `wrangler.toml`, then set the secret:

```bash
# Staging
npx wrangler secret put TURNSTILE_SECRET --env staging
# Production
npx wrangler secret put TURNSTILE_SECRET
```

Until the real widget exists, staging uses Cloudflare's own test key (it always passes). Its matching test secret is `1x0000000000000000000000000000000AA`; set that on staging so the forms can be tried end to end. Locally, `.dev.vars.example` has both test values.

### Email (Resend)

The site sends every email itself (`src/lib/email/`): the five thank-you emails after a form, the Inbox replies, and the early-access welcome. They go out through [Resend](https://resend.com) as `Angie at Vivafolia <notifications@vivafolia.com>` with Reply-To `hello@vivafolia.com`, as HTML and plain text, with no tracking. `hello@` stays on Namecheap Private Email; **do not change its MX records**.

| Setting | What it is |
|---|---|
| `EMAIL_DRIVER` | a plain variable in `wrangler.toml`. `resend` sends for real; empty sends nothing (the Inbox says so); `log` prints to the terminal for local runs and must never be set live |
| `RESEND_API_KEY` | the Resend key (a Wrangler secret). Make it a **sending-only** key, limited to vivafolia.com |
| `UNSUBSCRIBE_SECRET` | signs the Unsubscribe link in early-access emails (a Wrangler secret). Without it those emails are not sent |

One-time setup, in this order:

1. Resend dashboard > **Domains**: add `vivafolia.com`. Resend shows a few DNS records (SPF and DKIM). Add them where the domain's DNS lives (Cloudflare DNS, or Namecheap if that is where the nameservers are), then press Verify. Do not touch the MX records for `hello@`. Also add a DMARC record (`_dmarc` TXT: `v=DMARC1; p=none; rua=mailto:hello@vivafolia.com`) to start.
2. Set the secrets on each deployment. Wrangler asks for the value, so it never goes in a file or a chat: `npx wrangler secret put RESEND_API_KEY --env staging` and `npx wrangler secret put UNSUBSCRIBE_SECRET --env staging`, then the same two without `--env staging` for production. Use a long random text for `UNSUBSCRIBE_SECRET` and keep it: changing it breaks Unsubscribe links already sent.
3. Set `EMAIL_DRIVER = "resend"` in `wrangler.toml` (staging first), merge, and deploy.
4. Send yourself every email and check it in Gmail, Outlook.com, Yahoo and iCloud, on a phone, with images off and in dark mode (EMAILS.md, "Before launch").

If the domain isn't verified yet, the Inbox shows "Resend isn't set up to send from vivafolia.com yet" and keeps what you wrote, and the form emails are skipped (the messages are still saved).

Migrations are never run by the build. Run them yourself after merging a story that adds a numbered file in `migrations/`, staging first. Never edit a migration that has been applied.

## Nightly job: next year's edition

A Cron Trigger (`15 0 * * *`, UTC, set in `wrangler.toml`) runs `src/jobs/next-edition.ts` through the Worker's `scheduled` handler in `src/worker.ts`. For each yearly series whose newest edition ended before today (on the venue's calendar), it creates the next edition: the same name, category, address, cost, link, times, sources (with "last checked" cleared) and picture, with dates from the series' pattern (`src/lib/series.ts`). It makes a draft, except a same-date (`fixed`) edition, which goes live by itself unless the `auto_publish_fixed_editions` setting is `0`. It is safe to run more than once. Each new edition is logged in the audit log as `system`.

To try it on your own machine, run the Worker with `npx wrangler dev --test-scheduled` and open `http://localhost:8787/cdn-cgi/handler/scheduled`.

## Nightly clean-up: old personal details

Right after the next-edition job (same `15 0 * * *` trigger), `src/jobs/clean-up.ts` deletes what Privacy says is only kept for a while. The two numbers are in `RETENTION` in `src/config/site.ts`, and the Privacy page prints the same ones.

- **Early-access list:** 30 days after someone unsubscribes, their whole sign-up (name, email, answers) is deleted.
- **Messages from the forms** (suggestions, corrections, removals, claims): 24 months after they were handled (done or rejected), the message and the replies sent about it are deleted. A message nobody has handled is never deleted.

Each night that deletes anything adds one entry to the Audit log, by `system`, with counts only. It is safe to run more than once. Claimed listings keep the organiser's email on the listing itself; that is removed by hand when they ask.
