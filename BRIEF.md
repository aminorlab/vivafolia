# Vivafolia v1: starter brief for the AI coding tool

You're building **Vivafolia v1**, a festival and event guide for travellers. This brief tells you what to read, which stack to use, how the code is laid out, which rules can't be broken, and how we work week by week.

Put this file at the repo root. If your tool reads its own instruction file (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules`…), that file only needs one line: **"Read `BRIEF.md` first, then `docs/SPRINTS.md` for the current sprint."**

The owner is **Angie** (Singapore, UTC+8). She reviews every change. She's comfortable with Vue/Nuxt and React/Next.js but new to Astro, so keep Astro-specific code plain and add a short comment where an Astro idea isn't obvious (islands, `client:` directives, prerendering).

---

## 1. Read these first, in this order

| Doc | Read it for |
|---|---|
| `docs/CONTEXT.md` | What Vivafolia is, the **core rules**, every public page, the stack, the data model |
| `docs/DESIGN.md` | Colours, type, components, page layouts, voice, accessibility |
| `docs/ADMIN.md` | Every admin screen, validation rules, public pages and API, stats, **build order** and **done when** |
| `docs/DATABASE.md` | D1 setup, conventions, tables, views, common queries |
| `docs/METRICS.md` | How every number is counted, plus the **tests to write** (§5) |
| `docs/EMAILS.md` | The 14 emails (11 sent in v1), the shared template, sending rules |
| `docs/ROADMAP.md` | What's **not** in v1. Don't build anything listed there |
| `docs/SPRINTS.md` | The week-by-week plan, the sprint you're in and its stories |

Also in the repo:
- `migrations/0001_initial.sql` (schema) and `0002_countries.sql` (every country, hidden).
- `seed/sample_data.sql` (local and staging only, never production).
- `import/` (the CSV template plus a 7-row example that must pass every check).
- `emails/` (`template.html` and one `.html` + `.txt` per email).
- `prototype/` (see §7).

When the docs and this brief disagree, **the docs win**, except for the stack decisions in §3 and the rendering decisions in §4, which are newer. If two docs disagree, stop and ask Angie.

---

## 2. What v1 is, in five lines

- Travellers pick **what, where and when** in a sentence ("Show me *everything*, *anywhere*, *coming up next*"). They see festivals and events soonest first, each with a link to the official site.
- Angie finds every listing herself on public sources and enters it through a private admin. Vivafolia sells nothing and never speaks for an organiser.
- Every listing has a permanent page. Yearly festivals keep one address across years.
- Cookieless stats prove to organisers that Vivafolia sends them travellers. Each listing has a shareable organiser report.
- Launch countries: Singapore, Malaysia, Thailand, South Korea, Japan, Taiwan (`sg, my, th, kr, jp, tw`). Every other country stays hidden.

---

## 3. Stack (decided)

| Part | Choice | Notes |
|---|---|---|
| Framework | **Astro** (latest stable) + **`@astrojs/cloudflare`** | Server output, with some pages prerendered (§4) |
| Interactive parts | **Vue 3** via **`@astrojs/vue`** | `<script setup lang="ts">`, Composition API. No Options API, no Pinia unless a screen really needs shared state |
| Language | **TypeScript**, `strict: true` | Shared types for listings, submissions and stats events in `src/lib/types.ts` |
| Hosting | **Cloudflare Workers** | Free plan at v1 traffic |
| Database | **D1** (SQLite), binding `DB` | Plain prepared statements in `src/lib/db/`. **No ORM**: the SQL migrations are the schema |
| Images | **R2**, binding `IMAGES` | Served through the Worker with long cache headers |
| Raw stats | **Workers Analytics Engine**, binding `STATS` | Read back with the Analytics Engine SQL API (needs an API token secret) |
| Scheduled jobs | **Cron Triggers** | Nightly rollup, next-edition drafts, early-access clean-up |
| Admin sign-in | **Cloudflare Access** on `/admin/*` and `/api/admin/*` | Also verify the `Cf-Access-Jwt-Assertion` JWT in code (with `jose`, against the team's certs), then check the email is in `team_members` (403 if not) |
| Spam protection | **Turnstile** on `/contact` | Verify server-side with siteverify |
| Validation | **Zod** schemas in `src/lib/validation/` | The same schema runs in the browser and in the Worker |
| Email | **Resend** (decided in Sprint 7) | Send from `notifications@vivafolia.com` with Reply-To `hello@vivafolia.com`. Build `sendEmail()` behind an interface with a dev driver that logs to the console. Plug the provider in when Angie decides |
| Styling | `src/styles/tokens.css` (CSS variables from DESIGN.md) + scoped styles in components | No CSS framework |
| Fonts | Bricolage Grotesque and Manrope, **self-hosted** via `@fontsource` | Never Google Fonts: no third-party requests (privacy promise) |
| Tests | **Vitest** (with `@cloudflare/vitest-pool-workers` for Worker + D1 code) and **Playwright** for key flows | |
| Tooling | npm, current Node LTS, ESLint + Prettier, Wrangler | |

Read bindings the way the current `@astrojs/cloudflare` docs say. Don't copy older patterns from memory.

**Not used:** Nuxt, Next.js, Vercel, any ORM, Google Analytics, Google Fonts, any tracker, analytics script, cookie banner or `sharp` (it doesn't run on Workers).

---

## 4. How pages render

| What | How |
|---|---|
| Listing pages, Country pages, landing page, `/contact`, 404, Coming soon, organiser report | Rendered on the Worker when requested. Public pages are cached at the edge for 5 minutes (`s-maxage=300`). On publish, purge the affected URLs with Cloudflare's cache purge API (purge by URL); if that fails, the 5-minute expiry still meets the "appears within 5 minutes" target |
| `/about`, `/privacy`, `/terms`, `/list-your-event` | **Rendered on request** (`export const prerender = false`). They were prerendered at first, but a prerendered file is served before the prelaunch rule runs, so it would show before launch |
| Interactive parts | Vue islands: the sentence search + results, the Country page month strip and chips, the header destination picker, the contact forms, and the List your event "I'd use this" picks. Use `client:visible` or `client:idle` unless the island is above the fold |
| Admin | Astro pages under `/admin`, each with one Vue island per screen, calling JSON endpoints under `/api/admin/*`. `noindex`, never cached |
| Public HTML | Must work and read well **before** JavaScript loads (search engines and AI crawlers). Islands add filtering; they don't render the first list |

**Picture upload** (ADMIN.md §3a): Workers can't run `sharp`, so the **admin's browser** resizes the photo (2400px longest side) and encodes it as WebP with a canvas. The Worker then checks the type, size and width (≥1200px; ≥800px for gallery photos) and stores it in R2. This replaces ADMIN.md's "the Worker converts it".

**Location** (CONTEXT.md): the browser sends coordinates only when the visitor taps "Use my location". The Worker matches them against **simplified borders of the live countries** bundled with the code (point-in-polygon), returns a country, and **never stores or logs the coordinates**.

---

## 5. Project layout

```
/
├─ BRIEF.md                  this file
├─ docs/                     CONTEXT, DESIGN, ADMIN, DATABASE, METRICS, EMAILS, ROADMAP, SPRINTS
├─ migrations/               0001_initial.sql, 0002_countries.sql (never edit an applied one)
├─ seed/sample_data.sql      local + staging only
├─ import/                   CSV template + example
├─ emails/                   template + 14 emails (.html + .txt) — the source for the senders
├─ prototype/                static HTML prototypes (reference only, §7)
├─ scripts/                  build_countries.py (one-off; see below)
├─ public/                   robots.txt, logo/ (logo, white logo, favicons), email/ (logo@2x.png, logo-white@2x.png)
├─ src/
│  ├─ pages/                 Astro routes: index, [country]/index, [country]/[id], contact, about…,
│  │  ├─ admin/              admin screens
│  │  ├─ api/                public API (listings, countries, places, e, submissions)
│  │  │  └─ admin/           admin API (Access-protected)
│  │  └─ r/[token].astro     organiser report
│  ├─ components/            Vue (.vue) and Astro (.astro) components
│  ├─ layouts/               Public and Admin layouts
│  ├─ lib/
│  │  ├─ db/                 queries, one file per area (listings, series, countries, inbox, stats)
│  │  ├─ validation/         Zod schemas shared by browser and Worker
│  │  ├─ dates/              local dates/times, "next day", lead days (venue time zone)
│  │  ├─ email/              sendEmail interface, drivers, template filling
│  │  ├─ access.ts           Access JWT check
│  │  └─ types.ts
│  ├─ stats/                 beacon client, /api/e handler, bots.ts, rollup, source groups
│  ├─ jobs/                  cron handlers (rollup, next edition, clean-up)
│  └─ styles/tokens.css
├─ tests/                    unit (Vitest) and e2e (Playwright)
└─ wrangler.toml             bindings: DB, IMAGES, STATS; cron triggers; vars
```

`scripts/build_countries.py` is the only Python file. It runs once, rarely. Porting it to a Node script is an optional backlog item, not a priority.

---

## 6. Rules you must never break

**Product rules** (full list in CONTEXT.md, "Core rules"):
1. Festivals and events are equals, **sorted by date**. There is no "featured" or "boost" field in v1. Paid visibility isn't in v1 at all.
2. Listings are short and factual. Never copy organisers' descriptions, photos or logos. Every photo has alt text, a credit and where it's from.
3. Be honest about dates: "Expected … · to be confirmed", "Dates not announced yet". Never guess. Every listing shows its source and last-checked date.
4. Wording is **"From [source]"** and **"Official site ↗"**. Never "Hosted by", never "Book".
5. Times are **the venue's local time**, never converted. "8 pm – 12:15 am (next day)".
6. A listing can't be published without a source checked in the last 60 days.
7. Yearly festivals keep one permanent address; each year is an edition.

**Engineering rules:**
- **No cookies, no IDs, no IP addresses, no user agents stored.** Visitor country comes from `request.cf.country`. Repeat counting is stopped in the browser (`sessionStorage`).
- **Organiser numbers = admin numbers.** The report, admin cards, Insights and CSV read the same rollup tables through the same functions. Never estimate or pad (METRICS.md).
- **Validation runs twice:** in the browser for feedback, and in the Worker as the real check. Errors name the exact field.
- **Drafts can be incomplete.** Autosave never fails; the strict checks apply on publish (DATABASE.md, Conventions).
- **Every admin change writes to `audit_log`** (who, from the Access email). Entries are never edited or deleted; undo writes a new entry.
- **Migrations:** new numbered files only. Never edit one that's been applied.
- **Dates** `YYYY-MM-DD` in the venue's calendar; **times** `HH:MM` local; **timestamps** ISO-8601 UTC; **stats days** UTC.
- **Emails:** multipart HTML + plain text from the files in `emails/`, no tracking pixels, no rewritten links, `List-Unsubscribe` + `List-Unsubscribe-Post` on early-access emails.
- **Accessibility** (DESIGN.md): real buttons and links, `aria-pressed` / `aria-expanded`, labelled inputs, a visible orange focus ring, 4.5:1 contrast, respect `prefers-reduced-motion`.
- **Copy:** use the wording in the docs and prototypes exactly. It was chosen carefully. Don't write new user-facing text without flagging it for Angie.
- **Secrets** (API tokens, Turnstile secret, email key) go in Wrangler secrets, never in the repo.

---

## 7. The prototype (reference, not code to reuse)

`prototype/` holds static HTML pages exported from the design canvas (in the site zip they sit at the top level; Sprint 0 moves them). They're the **visual and wording reference**: match their layout, spacing and text, then rebuild them properly as Astro + Vue with real data.

| Prototype | Becomes |
|---|---|
| `landing.html` | `/` (the **final** landing page) |
| `singapore.html` | `/{country}` Country page |
| `japan/sapporo-snow-festival.html` | automatic listing page |
| `japan/sapporo-snow-festival-dedicated.html`, `…-cinematic.html` | dedicated page, Feature and Cinematic styles |
| `contact.html` | `/contact` (five forms) |
| `list-your-event.html`, `about.html`, `privacy.html`, `terms.html` | the same paths |
| `404.html`, `taiwan.html` | 404 and Coming soon |
| `report.html` | `/r/{token}` organiser report |
| `launching-soon.html` | what `vivafolia.com` shows **before launch** (§8): the logo, a "Launching early 2027" pill, "Coming soon.", a one-line pitch, the launch countries, a row of the 8 category drawings, and a `hello@vivafolia.com` link for organisers; static, no JavaScript |
| `admin/*.html` (16 screens: `index` = Dashboard, `insights`, `pitch-pack`, `listings`, `event`, `festival`, `new-listing`, `new-listing-details`, `dedicated-page`, `countries`, `country`, `inbox`, `import`, `audit-log`, `settings`, `sign-in`) | the `/admin` screens. `sign-in.html` only shows what Cloudflare Access's login looks like; don't build a login page |

Ignore the top-level `index.html` (not `admin/index.html`), `js/app.js` and the prototype's own `README.md`: that's the retired design A and an outdated readme. `js/data.js` is only the origin of `seed/sample_data.sql`.

The prototypes run on a small template runtime in the browser and use sample data; clicks, tabs and the sidebar work, but nothing is saved. When a prototype and ADMIN.md disagree on behaviour, ADMIN.md wins; on layout and wording, the prototype wins.

---

## 8. Environments

| | URL | Data | Access |
|---|---|---|---|
| Local | `wrangler dev` / `astro dev` | local D1 with `seed/sample_data.sql` | none |
| Staging | a `workers.dev` address or `staging.vivafolia.com` | its own D1 with sample data | **whole site** behind Access |
| Production | `vivafolia.com` | its own D1, empty at first; Angie enters real listings | always: only `/admin` and `/api/admin` are behind Access. Until launch the `PRELAUNCH` variable is `"true"` and every public route serves the **launching soon** page without touching the database; on launch day it is set to `"false"` |

Every pull request deploys a preview; `main` deploys to staging; production deploys are manual (a tagged release) until launch week.

---

## 9. How we work

We work in **one-week sprints** (plan in `docs/SPRINTS.md`).

- **Monday:** Angie picks the sprint's stories. Restate each story's "done when" before writing code.
- **One story at a time,** on its own branch with a small pull request. Each PR says what changed, how to test it, and any doc that needs updating.
- **Friday:** demo on staging, then a short retro (what worked, what didn't, what to change). Unfinished stories move to the next sprint. Don't stretch the week.
- **When something's unclear,** list the options with a recommendation and ask. Don't guess at product decisions, and don't add features from ROADMAP.md.
- **If the work changes how something behaves,** update the matching doc in the same PR.

**Definition of done** (every story):
1. TypeScript compiles with no errors, lint passes, and tests pass, with new tests for new logic (METRICS.md §5 for stats, validation rules from ADMIN.md).
2. Works on a 390px phone and on desktop. Keyboard works. Matches the prototype or board.
3. Meets the story's "done when", and any matching line in ADMIN.md's "Done when".
4. Deployed to staging and checked there.
5. No new personal data stored, no new third-party requests.

---

## 10. Decisions still open (build so they can be filled in later)

| Open item | Build it as |
|---|---|
| Email service | `sendEmail()` interface + dev driver; provider added in Sprint 7 |
| Business name and address | a setting / config value, used in Terms, Privacy and the email footer (`{business_address}`) |
| Reply time ("2 working days") | one config value (Singapore working days), used in forms, emails, Inbox due dates |
| How long messages are kept | one config value, plus a nightly clean-up job that reads it |
| Governing law | placeholder text in Terms, highlighted until filled |
| Search Console import | can move to after launch if Google's sign-in takes too long |

---

## 11. Your first task (Sprint 0)

1. Scaffold Astro + `@astrojs/cloudflare` + `@astrojs/vue` + TypeScript strict, ESLint, Prettier, Vitest, Playwright.
2. Add `wrangler.toml` with the `DB`, `IMAGES` and `STATS` bindings and an empty cron trigger.
3. From the site zip, copy `docs/`, `migrations/`, `seed/`, `import/`, `emails/` and `scripts/` into place, and move the prototype (every `.html` file, `admin/`, `css/`, `js/`, `japan/`, `assets/img/`) into `prototype/`. `assets/email/` goes to `public/email/` and `assets/logo/` to `public/logo/` (link the favicons from every page's head). Apply the migrations locally and load the seed.
4. Create `src/styles/tokens.css` from DESIGN.md, self-host the two fonts, and build the public layout's header (logo) and footer (About · List your event · Contact · Privacy · Terms, the "not affiliated" line, ©).
5. Add a temporary `/health` page that lists the live countries from D1.
6. Set up CI (typecheck, lint, test) and deploy to staging behind Access.
7. Put `launching-soon.html` live at `vivafolia.com/` as the page every public route shows while the `PRELAUNCH` variable is `"true"` (no JavaScript, no database; it runs on the Worker, because a middleware rewrite cannot reach a prerendered file). Access covers only `/admin/*` and `/api/admin/*`.

**Done when:** staging, behind Access, shows `/health` reading from D1; `vivafolia.com` shows the launching soon page to everyone; CI is green; `npm run dev` works from a fresh clone, with the steps in the repo's README.
