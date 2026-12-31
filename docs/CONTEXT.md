# Vivafolia: project context

## What it is
Vivafolia is a discovery site for **festivals and events at travel destinations**. A traveller picks where, when or what they're in the mood for, and sees what's on, soonest first, with a link to each official site.

v1 is deliberately simple: **a guide gathered by a passionate traveller, not a booking platform.** Listings are found on public sources, kept short, and entered by hand through a private admin. Vivafolia does not sell tickets, take bookings, or speak for any organiser.

## Who it's for
- **Travellers** (primary): people planning a trip who want to know what's happening while they're there, or who'd plan a trip around a festival.
- **Organisers, promoters and tourism boards** (secondary, later): v1 exists partly to show them a real product with real traffic. Cookieless stats (page views, clicks to official sites, where visitors come from, how far ahead they plan) are the evidence that Vivafolia sends travellers to them; each listing has a shareable organiser report.

## Docs
- `CONTEXT.md` (this file): what Vivafolia is, its rules, stack and roadmap.
- `DESIGN.md`: look and feel, tokens, components.
- `ADMIN.md`: admin screens, validation, public API, build order.
- `DATABASE.md`: D1 schema, setup, views and common queries (SQL in `migrations/` and `seed/`).
- `METRICS.md`: how every stat in the admin and organiser report is counted and calculated.
- `ROADMAP.md`: every feature planned after v1, numbered.
- `EMAILS.md`: every email Vivafolia sends (wording, when it's sent) and the one template they share.
- `SPRINTS.md`: the week-by-week build plan to launch.
- `BRIEF.md` (repo root): the starter brief for the AI coding tool: stack, layout, rules, how we work.

## Core rules (don't break these)
1. **Festivals and events are equals.** A festival, an event during a festival, and a standalone weekly event use the same listing format and are ranked by date. Nothing ranks higher because it's a festival. In v1 there is no paid placement and no "featured" field. Paid visibility may come with organiser plans in v2 (ROADMAP #10, #13; the site makes no promise either way). If it does, anything paid for is clearly labelled as paid, and money never changes a listing's facts or gets another listing removed.
2. **Short, factual listings only.** Each listing has: name, a one-line description in our own words (max 120 characters), when, where, cost as published, category and type, optional "During [festival]", official link, source and last-checked date. Never copy organisers' descriptions, photos or logos. Photos are optional: your own, a free licence, or written permission, always credited.
3. **Be honest about uncertainty.** Use "Expected … · to be confirmed" or "Dates not announced yet" (TBA) rather than guessing. Show the source and last-checked date on every listing.
4. **Link out, don't impersonate.** Wording is "From [source]" and "Official site ↗". Never say "Hosted by" or offer "Book" for a listing we gathered ourselves.
5. **Organisers can correct or remove** any listing (free, fast: aim for 2 working days). "Suggest an event" and "Is a listing yours?" stay visible.
6. **Yearly festivals keep one page.** A festival or event that returns every year is a series with a permanent URL; each year is an edition with its own dates. Dates that move (lunar, religious, organiser-announced) show as "Expected … · to be confirmed" or "Usually early February · dates not announced yet", never guessed. Postponed or cancelled editions stay visible with a clear notice until the original date passes.
7. **Times are local.** Show times in the venue's local time with the place name, never converted to the visitor's time zone. "8 pm – 12:15 am (next day)" for events past midnight.
8. **Keep it fresh.** A listing can't be published without a source checked in the last 60 days; the admin's "Due for re-check" list drives regular checks.

## How a visit works (landing page: final design)
The landing page combines the earlier design B's sentence with design A's list (both older designs are retired). Sample: "Landing page" on the canvas.
- **Sentence search:** "Show me *everything*, *anywhere*, *coming up next*." Each underlined word opens a small panel: **what** (the 8 categories, each with its drawing), **where** (Anywhere, Use my location, and a search box for cities, regions and countries, with popular cities), **when** (months with counts). Picks combine and the list updates as you go; tapping a selected chip clears it.
- **Starting destination**, in order: destination in the link → visitor's saved choice → the browser's location, only if the visitor has already allowed it → **anywhere**.
  - The page never asks for location when it loads. "Use my location" (under the sentence, and in the where panel) asks only when tapped.
  - A location sets the **country**, not the city (cities have too few listings to start with). It shows "Showing Japan, where you are now. Show anywhere instead". Outside the live countries it stays on anywhere and says "Nothing's listed near you yet, so here's everything we cover" with "Suggest an event near you".
  - The browser gives coordinates, not a country: the Worker matches them against simplified borders of the live countries, so there's no geocoding service or cost. Coordinates are never stored.
- **Start with a destination** (only while the place is "anywhere"): one row of country pills with counts, grouped by region ("Southeast Asia: Singapore 10 · Malaysia 2…"), right under the sentence. Tapping one sets the where word and the row disappears. It scrolls sideways on phones and as more countries go live, so it never grows taller.
- **Results:** "Festivals coming up" (or "Festivals while you're there" once a place is picked; tap one to show it plus events during it), at most 10 cards plus a "See all N festivals" card that switches the list to Festivals. Then "N listings, soonest first" with the All / Festivals / Events switch, and A's listing rows (date tile with the category drawing; country shown when it's anywhere) **grouped by month** under headings ("December 2026 · 13 listings", or "showing 10 of 13" while part of a month is hidden). It shows 10 at first, then "Show 20 more" with "Showing 30 of 100", so the page never jumps to the whole list. Picking a month shows one group with everything on during that month. Empty state: "Clear my picks" and "Suggest an event".
- **Browse by destination** (bottom of the page): the live countries' photo tiles, each opening its Country page, for people who scroll to the end. The pills at the top do the main job; big tiles up there pushed the listings off the first screen.
- **Long lists:** the layout is built for hundreds of listings: the top (sentence, destination row, festival row) stays the same height whatever the count, and the list grows 20 at a time. The Landing page board's "sample size" setting adds 82 made-up listings, marked "(sample)", to test this.
- **Destination picker** in the header: same choice as the sentence's where word, kept in sync; it's the way to switch destination on every other page. It must scale to 20+ countries. The only row of country pills is the landing page's one-line, sideways-scrolling destination row, shown only while the place is "anywhere"; don't add pill rows that wrap.
- **Every listing with an area or venue shows "Map ↗"** next to the place. It opens Google Maps, or Apple Maps on Apple devices. Country-wide festivals show "Across {country}".
- **Listing pages:** every listing has its own page at a permanent address (`/japan/sapporo-snow-festival`), made automatically from its data: picture (or the category drawing), key facts, official link, quick answers, past dates, and what else is on nearby. These are what search engines and AI assistants find, and what page views count.
- **Dedicated pages** (for selected festivals and events): a richer, hand-written page with sites, tips and photos that replaces the automatic page at the same address. See DESIGN.md and ADMIN.md §5a.
- **Country page** (`/singapore`, `/japan`…; in v1, one per live country): the country's photo and intro, counts, "On now", a 12-month strip with how many listings each month (pick one to narrow the list) plus category chips, every listing grouped by month, "Every year in {country}" (usual timing of yearly festivals), and the other live countries. Sample: Singapore. See DESIGN.md.
- **Public forms** (`/contact`, one page with five choices): Suggest an event, Fix a listing, Claim a listing, Remove a listing, and **Organiser early access** (email, what they'd use, optional name/event/idea, and a required tick to be emailed; `?type=early&want=self,page,green,trip` pre-ticks the picks from List your event). Links from listing pages open it with the choice and listing already set (`/contact?type=correct&listing=sapporo-snow-festival-2027`). Every message lands in the Inbox; Angie replies personally.
- **List your event** (`/list-your-event`, for organisers): a launch-page style page: "Your event. *Their next trip.*" with drifting listing cards, a ticker of real listings, "Three steps. That's it." with moving pictures, "Wherever they look, there it is." (where a listing appears), **"In the works."**, the v2 wishlist as four animated "Planned" cards (List it yourself, Your own feature page, Show your sustainability efforts, Help them plan the trip), each with "I'd use this" that carries into **Get early access**, then "See who's coming." (claim, with a sample report) and "Ready when you are." It makes no promises about price, accounts or dates, and doesn't say how tiers affect visibility.
- **Privacy** (`/privacy`) and **Terms** (`/terms`): plain-language, in the same personal voice, matching how the site actually works (no cookies, anonymous counts, location used once and never stored, forms used only to reply). Both are drafts: wording marked on the boards needs a decision (business name, email provider, how long messages are kept, reply time, governing law) and a lawyer's review before launch.
- **404** (`/404`): "This one's not here", why links break (yearly festivals keep their address; one-off events come off after they end), See what's on, Report a broken link, and the live countries.
- **Coming soon** (`/{country}` for a hidden country with `coming_soon` on, e.g. `/taiwan`): what's happening, Suggest an event there, and the live countries nearby. Not indexed by search engines. Other hidden countries return the 404.
- **Launching soon** (every public route before launch, while `PRELAUNCH` is "true"; `launching-soon.html` in `prototype/`): a centred page on a soft Warm Sand glow with the logo, a "Launching early 2027" pill, the heading "Coming *soon*.", one line of pitch ("Festivals and events wherever you’re travelling"), the launch countries (Singapore, Malaysia, Thailand, South Korea, Japan and Taiwan), a row of the 8 category drawings as tilted tiles, and a footer with an organisers' `mailto:hello@vivafolia.com` link and "© 2026 Vivafolia". The only link is that mailto. No forms, cookies, JavaScript or tracking. It's replaced by the real landing page at launch.
- **Footer** on every page: About · List your event · Contact · Privacy · Terms, the "not affiliated" line and ©.

## Tech stack
- **Hosting: Cloudflare.** Static pages and assets on Workers; free at v1 traffic.
- **Framework: Astro** with the Cloudflare adapter, **Vue 3** for the interactive parts (islands) and **TypeScript**. Public pages are server-rendered and cached at the edge for 5 minutes (purged on publish); About, Privacy, Terms and List your event are rendered on request too, so the launching soon page can hide them before launch. `/admin` and `/api` are server routes. Details in `BRIEF.md`.
- **Database: D1** (SQLite). Countries, listings (with addresses), series, sources, submissions, stats rollups, audit log. Raw stats in Workers Analytics Engine (cookieless). See `DATABASE.md`.
- **Images: R2.**
- **Admin login: Cloudflare Access** in front of `/admin` (free for a small team); no custom login system.
- **Spam protection: Turnstile** on public forms.
- **Visitor country:** `request.cf.country`. Never store IP addresses.
- Not used: Vercel (its free plan doesn't allow commercial use) and SiteGround (shared WordPress hosting).

## Data model (summary; full schema in DATABASE.md)
- `countries` (live or hidden, region for the picker, time zone, photo + credit, Country page intro). There is no places table: cities and regions come from listing addresses.
- `series` (yearly festivals/events: permanent URL, date pattern, "Usually…" text) → `listings` are one-offs or editions (`series_id`, `edition_year`); `calendar_dates` holds officially published lunar/religious dates per year
- `listings`: kind (festival | event), type label, category, optional festival link, one-line, country + standard address (whole country for festivals only / area / venue address; map link built from it), date status (confirmed | expected | tba), start/end dates, times mode + `listing_times` (local time), postponed/cancelled status, optional repeat rule, cost, official URL, publishing status (draft | published | archived)
- `listing_sources` (one or more, each with last-checked)
- Listings also have an optional organiser name and an optional picture (R2, with alt text, credit and where it's from)
- `dedicated_pages` → `page_sections` (written blocks) and `page_images` (gallery)
- `categories` (8 drawn categories: lights, street, heritage, cultural, music, fire, food, seasonal; one per listing, also the "What are you into?" filter in search). There are no separate moods.
- `submissions` (suggest / correct / remove / claim / early access), `stats_daily`, `search_daily`, `report_links`, `audit_log`

`seed/sample_data.sql` (generated from the static build's `js/data.js`) is the sample data for local development; production starts empty.

## Roadmap
- **v1 (now):** the final landing page (B's sentence + A's list) live on Cloudflare; admin + database; cookieless stats, Insights and organiser reports (a link, sent when an organiser asks; the monthly email comes later, ROADMAP #2); Country pages; public forms (suggest, fix, claim, remove). **Launch countries (decided 30 Nov 2026): Singapore, Malaysia, Thailand, South Korea, Japan and Taiwan** (`sg, my, th, kr, jp, tw`). Each goes live only when it passes the "Ready to be live" checklist (2+ published listings, time zone, credited photo or fallback, intro). Taiwan (`tw`, Asia/Taipei) has no sample listings yet; it needs its first listings, intro and photo. Every other country stays hidden. **About page** (`/about`, `about.html` in the static build): personal, not official, for now: a note in Angie's own first-person voice ("I", never "we"), signed "Happy travels, Angie". It covers why she started Vivafolia, how she puts it together (finds every listing herself from official sources, listed by date, honest about unconfirmed dates, doesn't sell tickets), privacy in one line, where she's started (the six launch countries), and a note to organisers (list, correct or claim, remove; she replies within 2 working days).
- **After v1:** every planned feature (v1.5, the v2 organiser tools, later work and undecided ideas) is numbered in **`ROADMAP.md`**.

## Search and analytics
- **Search (SEO):** server-rendered HTML, one permanent page per listing, the year in titles, Event structured data only for confirmed dates, a sitemap, Google Search Console, Bing Webmaster Tools, and Naver Search Advisor (Korea). Ping IndexNow on publish.
- **AI answers (GEO/AEO):** let search and AI search crawlers in (in Cloudflare's AI bot settings, keep Search allowed; don't use the legacy "Block AI bots" switch, which also blocks crawlers that do both search and training, like Googlebot). Write facts as short, self-contained sentences, with quick answers on every listing page.
- **Analytics:** our own cookieless tracking only, with no Google Analytics. Visit sources come from the referrer and tracking tags (METRICS.md §3.13); search terms come from Search Console.

## Legal notes (not legal advice)
Facts (dates, venues, prices) are generally not protected; descriptions and photos are. Don't scrape sites whose terms forbid it. Respond quickly to removal requests. Get a lawyer's quick review before launch.
