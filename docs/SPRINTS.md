# Vivafolia v1: sprint plan

One-week sprints from **3 December 2026** to launch in the week of **8 March 2027**. Each sprint ends with something working on staging. Angie builds with an AI coding tool (see `BRIEF.md`), and runs a content track alongside: listings, photos, accounts and legal.

## How each week runs

- **Monday, plan (30 min):** pick the sprint's stories, read each one's "done when", and start the AI tool on the first story.
- **Every day:** one story at a time, as a small pull request with its preview deploy. Angie reviews and merges.
- **Friday, demo and retro (30 min):** try every finished story on staging against its "done when". Then three questions: what worked, what didn't, what to change next week.
- **Slipping is normal.** Unfinished stories move to the next sprint; never stretch a week. If two sprints in a row slip, cut or postpone a story marked *after launch* rather than moving the launch week.
- **Definition of done** for every story is in `BRIEF.md` §9.
- **Tracker:** the same stories are in the "Vivafolia v1 sprint tracker" sheet, with Who, Status and Priority, for ticking off.

## Launch-critical vs after launch

Stories marked **(L)** are needed to launch. The others are v1 but could ship in the weeks after launch. **Faster launch option:** do all (L) stories first and launch after Sprint 8 (mid-February). Sprints 9–11 then become the first weeks after launch.

## At a glance

| Sprint | Dates | Goal |
|---|---|---|
| S0 · Set up | Thu 3 – Fri 4 Dec | A skeleton that deploys: Astro + Vue reading D1 on staging. |
| S1 · Listing and Country pages | Mon 7 – Fri 11 Dec | Real pages from the database: every listing and country has its address. |
| S2 · Landing page | Mon 14 – Fri 18 Dec | The final landing page: sentence search over the real list. |
| S3 · Admin sign-in and listing editor | Mon 21 Dec – Fri 1 Jan (Christmas and New Year: half pace) | Angie can create, check and publish a listing. |
| S4 · Freshness, yearly festivals, festivals | Mon 4 – Fri 8 Jan | Listings stay fresh and yearly festivals roll over by themselves. |
| S5 · Pictures and Countries | Mon 11 – Fri 15 Jan | Photos with credits, and countries Angie can switch live. |
| S6 · CSV import and the static pages | Mon 18 – Fri 22 Jan | Bulk entry for Angie, and every remaining public page. |
| S7 · Forms, Inbox and emails | Mon 25 – Fri 29 Jan | Organisers and travellers can reach Angie, and get the right reply. |
| S8 · Stats | Mon 1 – Fri 5 Feb | Every visit is counted honestly, and organisers can see it. |
| S9 · Insights and pitch pack | Tue 9 – Fri 12 Feb (4 days: CNY holiday Mon 8) | Angie can see what's working and pitch it. |
| S10 · Dedicated pages | Mon 15 – Fri 19 Feb | Hand-written feature pages for selected festivals. |
| S11 · Audit log, Settings, search engines | Mon 22 – Fri 26 Feb | The admin is complete, and search engines hear about changes. |
| S12 · Hardening | Mon 1 – Fri 5 Mar | Ready for real visitors. |
| L · Launch | Mon 8 – Fri 12 Mar (Hari Raya Puasa: Wed 10) | Vivafolia is live. |

## S0 · Set up

**Thu 3 – Fri 4 Dec** · A skeleton that deploys: Astro + Vue reading D1 on staging.

**Build (AI tool + Angie's review)**
- Scaffold Astro + Cloudflare adapter + Vue + TypeScript strict, lint, Vitest, Playwright **(L)**
- wrangler.toml with DB, IMAGES, STATS bindings; migrations + seed applied locally **(L)**
- tokens.css, self-hosted fonts, public layout with header and footer **(L)**
- CI (typecheck, lint, test) and staging deploy behind Access; /health lists live countries **(L)**
- Launching soon page live on every public route of vivafolia.com while `PRELAUNCH` is "true"; Access only on /admin/* and /api/admin/* **(L)**

**Angie**
- Cloudflare account; move vivafolia.com DNS to Cloudflare
- Create the GitHub repo; add BRIEF.md, docs/ and the zip's folders
- Turn on Cloudflare Zero Trust (free) and add your email to an Access policy
- Pick the AI coding tool and give it BRIEF.md
- hello@vivafolia.com stays your Namecheap Private Email inbox (keep its MX records); the site will send from notifications@vivafolia.com with Reply-To hello@

**Done when:** Staging (behind Access) shows /health reading from D1; vivafolia.com shows the launching soon page; CI is green.

## S1 · Listing and Country pages

**Mon 7 – Fri 11 Dec** · Real pages from the database: every listing and country has its address.

**Build (AI tool + Angie's review)**
- Public API: /api/listings, /api/countries, /api/places from the views, sorted by date, 5-minute edge cache **(L)**
- Automatic listing page /{country}/{id}: facts, quick answers, past dates, nearby, Map ↗; series address shows the current or next edition **(L)**
- Titles, descriptions, canonical; Event JSON-LD only for confirmed dates **(L)**
- Country page: intro, counts, On now (venue time zone), 12-month strip + category chips (Vue island), Every year **(L)**
- 404 with status 404; Coming soon for hidden countries with coming_soon (noindex); other hidden countries 404 **(L)**
- sitemap.xml and robots.txt (search and AI search crawlers allowed) **(L)**

**Angie**
- Start a research list of real listings, Singapore first
- Decide the email service (Cloudflare email sending, Postmark or Resend)

**Done when:** Sample listings and Singapore render on staging; Google's Rich Results Test passes for a confirmed listing; a hidden country returns 404.

## S2 · Landing page

**Mon 14 – Fri 18 Dec** · The final landing page: sentence search over the real list.

**Build (AI tool + Angie's review)**
- Sentence search island: what / where / when panels, chips, picks combine, tap a chip to clear **(L)**
- Starting destination: link → saved choice → location (only if already allowed) → anywhere; Use my location; Worker matches coordinates to live-country borders, never stored **(L)**
- Destination row (only while anywhere), festivals row (10 + See all), list grouped by month, Show 20 more, empty state **(L)**
- Picks mirrored in the URL; header destination picker in sync on every page **(L)**
- Test with 100+ sample listings: the top keeps its height, the list grows 20 at a time **(L)**

**Angie**
- Review the landing page on your phone and note anything off
- Choose country tile photos (own, free licence or permission) and note credits

**Done when:** Matches landing.html at 390px and desktop; phone Lighthouse ≥ 90 for performance and accessibility.

## S3 · Admin sign-in and listing editor

**Mon 21 Dec – Fri 1 Jan (Christmas and New Year: half pace)** · Angie can create, check and publish a listing.

**Build (AI tool + Angie's review)**
- Access JWT check on /admin and /api/admin (401 without a valid token, 403 if the email isn't in team_members); audit_log written on every change **(L)**
- On staging the JWT check must accept **two Access audiences (AUDs)**: staging.vivafolia.com and its preview URLs have separate Access applications. Production accepts one. Read them from a comma-separated `ACCESS_AUD` secret **(L)**
- Listings table: search, filters (country, status, kind, month), All / Festivals / Events **(L)**
- Listing editor: What, When (date status, times switch, postponed/cancelled), Where (scope, address, city suggestions, map link), Cost & link, Sources; autosave drafts **(L)**
- Shared Zod validation; Before you publish checklist; 'Publish · n to fix'; duplicate warning **(L)**
- New listing step 1 (paste the official page); live preview row; publish purges the cache **(L)**

**Angie**
- Enter 5 real Singapore listings on staging and time each one (target: under 2 minutes)
- Write down anything slow or confusing in the editor

**Done when:** Draft to published in under 2 minutes and on the site within 5; an invalid listing can't be published and the error names the field; /admin asks for the Access login.

## S4 · Freshness, yearly festivals, festivals

**Mon 4 – Fri 8 Jan** · Listings stay fresh and yearly festivals roll over by themselves.

**Build (AI tool + Angie's review)**
- Re-check rules: Freshness column, 'Needs re-check · n' filter, banner, Checked today, sidebar badge **(L)**
- Series and editions: edition switch, Every year section, date patterns, calendar_dates **(L)**
- Nightly job: next edition as a draft the day after one ends (auto-publish only fixed dates) **(L)**
- Festival detail: Events during this festival, Add event during this festival, carry events over **(L)**
- Listing page card: automatic page, address, search-results preview **(L)**

**Angie**
- Set up the production database (site still behind Access) and enter real listings there from now on
- Content: Singapore and Malaysia

**Done when:** A test fixed-date festival rolls to next year's draft; re-check counts match the rules in tests.

## S5 · Pictures and Countries

**Mon 11 – Fri 15 Jan** · Photos with credits, and countries Angie can switch live.

**Build (AI tool + Angie's review)**
- Picture upload: browser resizes + converts to WebP, Worker checks and stores in R2; focus point; alt text, credit and source required **(L)**
- Countries list: All / Live / Hidden, region chips, 'Searched for · n', search, paging **(L)**
- Country details: basics, tile photo, intro, cities + Merge, Ready to be live checklist, Live and Coming soon switches **(L)**

**Angie**
- Photos and credits for the six countries; a 160-character intro for each
- Content: Thailand

**Done when:** Switching a country live or hidden changes the site; a photo without a credit can't be saved.

## S6 · CSV import and the static pages

**Mon 18 – Fri 22 Jan** · Bulk entry for Angie, and every remaining public page.

**Build (AI tool + Angie's review)**
- Import CSV: Upload → Check → Import as drafts; the 7-row example passes; Download errors as CSV **(L)**
- About, Privacy, Terms (placeholders from config), prerendered **(L)**
- List your event: animations, 'I'd use this' picks carried into /contact?type=early&want=… **(L)**
- Every header and footer link wired; prefers-reduced-motion respected **(L)**

**Angie**
- Import South Korea and Japan listings by CSV
- Send the Privacy and Terms drafts to a lawyer

**Done when:** The example CSV imports 7 drafts with no errors; static pages match their boards.

## S7 · Forms, Inbox and emails

**Mon 25 – Fri 29 Jan** · Organisers and travellers can reach Angie, and get the right reply.

**Build (AI tool + Angie's review)**
- /contact: five forms, validation in browser and Worker, Turnstile, rate limit, reference number **(L)**
- POST /api/submissions; claims flagged when the email domain matches the official site **(L)**
- Inbox: status tabs, message pane, actions by type, reply box with saved replies, notes, timeline; early-access tally + CSV **(L)**
- Email: provider plugged into sendEmail(); emails #1–11 from emails/ (HTML + text); unsubscribe link and headers **(L)**

**Angie**
- Add SPF, DKIM and DMARC for vivafolia.com
- Send every email to real Gmail, Outlook.com, Yahoo and iCloud inboxes and check them

**Done when:** Each form sends the right email to a real inbox; a removal request shows a due date 2 working days out.

## S8 · Stats

**Mon 1 – Fri 5 Feb** · Every visit is counted honestly, and organisers can see it.

**Build (AI tool + Angie's review)**
- Beacon client: visit, pageview, impression, click and search events; sessionStorage per visit, no cookies **(L)**
- /api/e → Analytics Engine with country and lead days; bots, prefetch and team excluded **(L)**
- Nightly rollup to stats_daily, lead_daily, search_daily, source_daily; METRICS.md §5 tests **(L)**
- Dashboard numbers; Performance and Who's looking cards **(L)**
- Organiser report /r/{token} (noindex, 30-day expiry) and Copy report link **(L)**

**Angie**
- Keep entering listings (aim for 15+ per launch country)
- Line up Taiwan research for next week

**Done when:** A test visit shows in the next day's numbers; the report and the admin card show identical numbers.

## S9 · Insights and pitch pack

**Tue 9 – Fri 12 Feb (4 days: CNY holiday Mon 8)** · Angie can see what's working and pitch it.

**Build (AI tool + Angie's review)**
- Insights: 30 days / 90 days / 12 months, by destination, every block, Download CSV
- Pitch pack: options, the one-page summary, Copy link, Download PDF (print stylesheet)
- Searches with no results feed Countries' 'Searched for · n'

**Angie**
- Taiwan: first listings, intro and photo

**Done when:** Insights numbers match the rollup tables for a seeded test month.

## S10 · Dedicated pages

**Mon 15 – Fri 19 Feb** · Hand-written feature pages for selected festivals.

**Build (AI tool + Angie's review)**
- Dedicated page editor: blocks, drag to reorder, show/hide, Add a block, Photos card, search overrides, 'I've read the whole page' tick
- Render Feature and Cinematic styles at the listing's address, with the automatic blocks (hero, festival week, every year, nearby, for organisers)

**Angie**
- Write your first dedicated page (e.g. Sapporo Snow Festival)

**Done when:** Publishing replaces the automatic page at the same address; 'Use the automatic page instead' brings it back.

## S11 · Audit log, Settings, search engines

**Mon 22 – Fri 26 Feb** · The admin is complete, and search engines hear about changes.

**Build (AI tool + Angie's review)**
- Audit log screen: filters, Show changes, Undo (as a new entry), Download CSV
- Settings: team, categories, re-check rules, publishing, saved replies, organiser reports, email test, Search Console
- Search Console weekly import into search_terms (can follow launch)
- IndexNow ping on publish and on changes **(L)**
- Nightly clean-up: early-access details deleted within 2 working days of unsubscribing; message retention job **(L)**

**Angie**
- Verify the domain in Google Search Console, Bing Webmaster Tools and Naver Search Advisor
- Apply the lawyer's feedback; fill business name, address, reply time, retention, governing law

**Done when:** Undo reverts a change and logs it; Settings changes appear in the audit log.

## S12 · Hardening

**Mon 1 – Fri 5 Mar** · Ready for real visitors.

**Build (AI tool + Angie's review)**
- Accessibility pass (DESIGN.md): keyboard, focus, contrast, screen-reader labels, admin too **(L)**
- Performance: phone Lighthouse, image sizes, cache headers **(L)**
- Security review: Access on every admin route, input validation, security headers, no personal data in stats **(L)**
- Full Playwright run: search, listing page, each form, publish flow, organiser report **(L)**

**Angie**
- Re-check every listing; each launch country passes 'Ready to be live'
- Final email tests (real inboxes or Litmus / Email on Acid)

**Done when:** Every (L) story is Done in the tracker, and each launch country passes 'Ready to be live'.

## L · Launch

**Mon 8 – Fri 12 Mar (Hari Raya Puasa: Wed 10)** · Vivafolia is live.

**Build (AI tool + Angie's review)**
- Production: set `PRELAUNCH` to "false" so the real site replaces the launching soon page (Access stays on /admin and /api/admin) **(L)**
- Switch launch countries live; submit the sitemap; ping IndexNow **(L)**
- Watch errors and the dashboard; fix what comes up **(L)**

**Angie**
- Announce it; start organiser notes one at a time (email #14, never in bulk)

**Done when:** vivafolia.com is public, indexed, and counting visits.

## Still to decide (dates they're needed by)

| Decision | Needed by |
|---|---|
| Email service | S7 (decide in S1) |
| Business name and address | S11 |
| Reply time (2 working days?) | S7 |
| How long messages are kept | S11 |
| Governing law | S11 |
| Lawyer review of Privacy and Terms | sent S6, back by S11 |
