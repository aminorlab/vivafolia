# Vivafolia: database

The database is **Cloudflare D1** (SQLite). The schema lives in `migrations/0001_initial.sql`. Every country, hidden, is in `migrations/0002_countries.sql`, which `scripts/build_countries.py` generates. Sample data for development lives in `seed/sample_data.sql`. Both are in the site zip, and both have been tested together in SQLite with foreign keys on.

Read `CONTEXT.md` for what Vivafolia is, `ADMIN.md` for the screens that use these tables, and `METRICS.md` for how the stats tables are filled.

## Setup

```bash
npx wrangler d1 create vivafolia                     # once; copy the binding into wrangler.toml as DB
npx wrangler d1 migrations apply vivafolia --local   # creates the tables and adds every country (hidden)
npx wrangler d1 execute vivafolia --local --file seed/sample_data.sql
npx wrangler d1 migrations apply vivafolia --remote  # production: schema + all countries, no sample data
```

- **Country list:** `pip install country_converter pytz`, then `python scripts/build_countries.py` rewrites `0002_countries.sql`.
  - Names are short English names. Regions are UN sub-regions renamed for travellers (Southeast Asia, Middle East, Pacific…). The time zone is the country's main zone.
  - Countries with several time zones are listed in the file's header comment.
  - It uses `ON CONFLICT DO NOTHING`, so running it again never overwrites a country you've edited.
  - To add newly recognised countries later, put the regenerated file in a new migration rather than editing an applied one.
- New changes go in new numbered files (`migrations/0002_….sql`). Never edit a migration that has already been applied.
- D1 enforces foreign keys. Local SQLite needs `PRAGMA foreign_keys = ON`.

## Conventions

- **Dates** are `'YYYY-MM-DD'` in the venue's calendar.
- **Times** are `'HH:MM'` in the venue's local time, and are never converted to UTC or to the visitor's time zone. An end time earlier than the start time means the next day.
- **Timestamps** (`created_at` and the like) are ISO-8601 UTC, e.g. `2026-11-29T07:30:00Z`.
- **Stats days** are UTC days.
- **IDs** are readable slugs:
  - countries use the ISO code (`sg`);
  - series use the slug without a year (`sapporo-snow-festival`);
  - editions add the year (`sapporo-snow-festival-2027`);
  - one-off listings use a plain slug.
- **Drafts can be incomplete.** The rule that "published listings must be complete" sits in a CHECK that only applies when `status = 'published'`, so autosaving a half-filled form never fails.
- **No personal data in stats tables.** The only personal data anywhere is a submitter's name and email in `submissions`, and a claimed listing's `claimed_by_email`.

## How the tables fit together

```mermaid
erDiagram
  countries ||--o{ series : has
  countries ||--o{ listings : has
  categories ||--o{ listings : "drawn as"
  series ||--o{ listings : "editions (one per year)"
  series ||--o{ calendar_dates : "official lunar / religious dates"
  listings ||--o{ listings : "event during festival"
  listings ||--o{ listing_times : "times (local)"
  listings ||--o{ listing_sources : "sources"
  series |o--o| dedicated_pages : "richer page (yearly)"
  listings |o--o| dedicated_pages : "richer page (one-off)"
  dedicated_pages ||--o{ page_sections : "blocks"
  dedicated_pages ||--o{ page_images : "gallery"
  listings ||--o{ report_links : "organiser report"
  listings ||--o{ submissions : "about"
  report_links ||--o{ submissions : "sent from"
  submissions ||--o{ submission_replies : replies
  imports ||--o{ listings : "drafts from a CSV"
  listings ||--o{ stats_daily : "rollups"
  listings ||--o{ lead_daily : "rollups"
```

## Tables

### Countries

**`countries`**
- Columns: ISO id, page address (`slug`, as in `vivafolia.com/japan`), name, picker region, `tz` (the default time zone for its listings), optional R2 photo with credit and alt text, `intro`, `is_live`, `coming_soon`, sort order.
- `coming_soon` (hidden countries only; a CHECK stops it being on while live): the country's address shows the Coming soon page instead of a 404. Use it for launch countries that are being filled in, like Taiwan.
- `intro` is the Country page intro: up to 160 characters, in our own words.
- A photo needs a credit and alt text.
- "Going live" also needs at least 2 published listings. The admin checks this, not the database.

**There is no places table.** Cities and regions come from listing addresses (`locality`, `admin_area`). The `v_places` view lists them for search, "Popular:" and future city pages.

### Categories

**`categories`**
- The 8 drawn categories: lights, street, heritage, cultural, music, fire, food, seasonal.
- Each has a label, sort order, background colour, ink colour (Deep Teal on light backgrounds, white on dark) and inner SVG.
- Each listing has one category, and the "What are you into?" filter in search uses them too. There are no separate moods.

### Yearly festivals and events

**`series`**
- A festival or event that comes back every year. Its permanent URL is `/{countries.slug}/{series.id}`.
- `date_pattern` decides next year's dates:

| `date_pattern` | `pattern_rule` | Next edition is created as |
|---|---|---|
| `fixed` | `'12-24'` or `'04-13/04-15'` | **Confirmed**, published automatically |
| `weekday_rule` | RRULE, e.g. `FREQ=YEARLY;BYMONTH=2;BYDAY=1FR` | **Expected**, waits for a check |
| `calendar` | — | **Expected** if a `calendar_dates` row exists for that year, otherwise **To be announced** |
| `announced` | — | **To be announced**, showing `usually_text` |

- `usually_text` is what the site shows until dates are announced (e.g. "Usually early February").
- `usual_month` drives the re-check timing.

**`calendar_dates`**
- Lunar and religious dates, one row per series per year. Examples: Thaipusam, Chinese New Year, Vesak, Yi Peng.
- Each row is copied from an official source (`source_url`) by a person. **Never compute these.**

### Listings

**`listings`**
- One row per one-off listing, or per **edition** of a series (`series_id` + `edition_year`, unique together).
- **Kind and category:** `kind` is festival or event. `type_label` is up to 30 characters. `category_id` is one of the eight categories.
- **Description:** `one_line` is 20–120 characters when published, with no line breaks.
- **"During a festival":** `festival_id` points to a festival edition. A trigger checks that it's a festival.
- **Where:** `country_id` plus standard address fields.
  - `location_scope`:
    - `country`: the whole country ("Across Singapore"). **Festivals only.**
    - `area`: a city, district or street with no single venue ("Orchard Road, Singapore").
    - `address`: a specific venue.
  - Address fields: `venue_name` (or the area's name), `street` and `street2` (if known), `locality` (city or town), `admin_area` (state, province or prefecture), `postal_code`.
  - **When published:** `area` needs a city or region; `address` needs a venue name and a city.
  - **Map:** optional `latitude`/`longitude` (both or neither), and an optional `map_url` (a pasted Google or Apple Maps link, which beats the generated one).
  - **Time zone:** `tz` only when the venue's zone differs from the country's (e.g. Bali vs Jakarta).
- **When:**
  - `date_status` is confirmed, expected or tba.
  - `start_date` and `end_date`; an empty end date means a single day.
  - `typical_month` is for one-off tba listings; editions use the series month.
  - `times_mode` is all_day, start_end, sessions, varies or tba.
  - `recurrence` (an RRULE) is for weekly or monthly repeats. Editions can't have one.
- **Changes:** `change_status` is none, postponed or cancelled. `rescheduled_from` keeps the original start date.
- **Cost and link:** `cost_text` as published, the `is_free` flag, and `official_url`, which must be https.
- **Organiser:** optional `organiser_name` (2–80 characters), shown as "Organised by …" on the listing page.
- **Picture** (optional, for the listing page; stored in R2):
  - `image_key` (the R2 key, e.g. `listings/sapporo-snow-festival-2027/7f3a.webp`), `image_w`, `image_h` (at least 1200 px wide).
  - `image_alt` (what it shows) and `image_credit` (shown under it) are required with a picture.
  - `image_source` is `own`, `licence` or `permission`. For `licence` and `permission`, `image_source_note` must say which licence (with a link) or who gave permission and when.
  - `image_focus_x` and `image_focus_y` (0–100, default 50) are the focus point: where the photo stays in view when it is cropped.
  - Files are stored as `listings/<id>/<random>.webp` and served from `/img/<key>`. A new upload always gets a new name, so editions that share a photo never lose it when one is replaced; old files are left in place.
  - No picture: the page shows the category drawing.
  - The nightly job copies the picture fields to the next edition's draft.
- **Publishing and claims:** `status` (draft, published or archived). `claimed_at` and `claimed_by_email` are set together when a claim is approved.

**`listing_times`**
- One row per time slot, all in local time:
  - `start_end` has 1 row.
  - `sessions` has 2 or more rows, each with `days = 'all'`.
  - `varies` has rows labelled by day, e.g. `'24 & 31 Dec'`.
- An optional `last_entry`.

**`listing_sources`**
- Where each fact came from: URL, domain (shown as "From {domain}"), what it was used for, `last_checked`.
- At most one primary source per listing.
- `last_checked` can be empty on a fresh next-edition draft, which makes it "Not checked yet".

### Dedicated pages

A dedicated page is a richer, hand-written page that **replaces the automatic listing page at the same URL**, so search rankings carry over. Unpublishing it brings the automatic page back.

**`dedicated_pages`**
- Belongs to a series (yearly; kept for every edition) **or** a one-off listing, never both.
- `status` is draft or published. `style` is `feature` (default) or `cinematic`: the same blocks in a different look (DESIGN.md). Optional `seo_title` (max 60) and `seo_description` (max 155); empty means automatic.
- `last_reviewed`: when the curator last read the whole page. The admin asks again when the listing's dates change, or after 6 months.

**`page_sections`**
- The page's blocks, in `position` order: `kind` is `stats`, `intro`, `places`, `plan`, `gallery` or `faq`, with an optional `title` and `visible` flag.
- `body` is JSON, shaped by kind:
  - `stats` ("At a glance"): `{"items": [{"value": "2M+", "label": "visitors each year"}], "source_url": "https://…"}`, 3–5 items, each value up to 6 characters. Every number needs the source.
  - `intro`: `{"paragraphs": ["…", "…"], "image": null | {"r2_key", "w", "h", "alt", "credit", "source", "source_note"}}`, up to 3 paragraphs and 800 characters in total. The optional photo sits beside the text (portrait works best).
  - `places`: `{"items": [{"name", "where", "what", "best", "hours": null | "…", "map_url": null | "https://…", "image": null | {"r2_key", "w", "h", "alt", "credit", "source", "source_note"}}]}`. `what` is up to 320 characters. `hours: null` means "use the listing's times" (shows "not announced yet" until there are some).
  - `plan`: `{"items": [{"lead": "Pair it with Otaru.", "text": "…"}]}`
  - `gallery`: `{"layout": "mosaic"}`. The photos are in `page_images`: the first 5 make the mosaic, the first 3 also show as thumbnails in the hero, and all of them open in "See all photos".
  - `faq`: `{"include_auto": true, "items": [{"q", "a"}]}`. `include_auto` adds the automatic "When is …?" answer first.
- The automatic blocks aren't stored; the template adds them: the hero (listing photo, title, countdown, key facts, Add to calendar, Share), **Festival week** (a day strip for listings up to 14 days long, with other published listings in the same region that overlap), Every year, Nearby, and **For organisers** (always shown).

**`page_images`**
- Gallery photos in `position` order: R2 key, size (at least 800 px wide), required `alt` and `credit`, `source` (own, licence or permission, with `source_note` for the last two), and an optional caption.

### Inbox

**`report_links`**
- Private organiser report links. The token is 22+ characters and expires after 30 days.

**`submissions`**
- Suggest, correct, remove and claim requests, and organiser **early access** sign-ups, from the site or from a report link. Early-access sign-ups are saved as done (handled by `system`) because they need no answer; the Inbox shows them as a tally and a CSV.
- Corrections, removals and claims must name a listing. Claims, removals and early access need an email; claims also a name. `url` must be https.
- `unsubscribed_at` (early access only): set when someone leaves the list; no more emails, and the row's personal details are deleted by the next night's clean-up, within 2 working days.
- `details` is JSON with the form's structured answers:
  - suggest: `{"country": "tw" | "other", "country_other": "", "city": "", "when": "", "is_organiser": true | false | null}`
  - correct: `{"wrong": ["Dates", "Times", "Place", "Cost", "Official link", "Cancelled or postponed", "Something else"]}` (the ones picked)
  - claim: `{"role": "Marketing", "confirmed_authority": true, "domain_match": true | false}` (`domain_match` is set by the Worker, never the form: the sender's email is at the listing's official site)
  - remove: `{"reason": "organiser" | "ended" | "private" | "other"}`
  - early: `{"features": ["List it yourself", "Feature page", "Sustainability", "Trip planning", "Something else"], "organisation": "", "opt_in": true}`
- `draft_listing_id` links to the draft made with "Create draft from this".
- Also stores the status and an internal note.

**`submission_replies`**
- Replies sent from the Inbox.

### Stats

These are nightly rollups from Analytics Engine; see METRICS.md.

**`stats_daily`**
- One row per day, listing (`''` = site-wide), metric (visitor, pageview, impression or click) and visitor country.

**`lead_daily`**
- Listing page views by days until the start (0–365). Used for the "how far ahead" buckets and the median.

**`search_daily`**
- Finder use: tab, month, category, place, and searches with no results.

**`search_terms`**
- Google Search Console queries per listing page, imported weekly.

**`source_daily`**
- Where visits came from: one row per day, `source_group` (search, ai, social, own, other or unknown), `source` (e.g. `google`, `chatgpt`, a `utm_source` or a referring domain), `campaign` (`utm_campaign`) and `landing_path`.
- Counts: `visits`, `listings_seen` and `clicks_out` during those visits. How a visit is classified is in METRICS.md §3.13.

### Admin

**`settings`**
- Key/value pairs: re-check thresholds, publishing source age, duplicate warning, automatic publishing of same-date editions, removal reply time, report link lifetime, monthly reports (off until ROADMAP #2), ranking line, and email sender name, address and reply-to address (defaults: `Angie at Vivafolia`, `notifications@vivafolia.com`, reply-to `hello@vivafolia.com`).
- The `v_listing_freshness` view has the same numbers built in. Change both together.

**`team_members`**
- Who may use the admin: email and role (`owner` or `editor`; editors can't change Settings).
- Mirrors the Cloudflare Access policy. The Worker checks both the Access token and this table, always: a valid token whose email isn't in this table gets 403.

**`saved_replies`**
- Inbox reply templates with `{name}`, `{listing}` and `{change}` placeholders.

**`imports`**
- One row per CSV import: filename, counts, and a JSON report of per-row checks.
- Drafts point back to it through `listings.import_id`.

**`audit_log`**
- Every admin change: who, which action (create, update, publish, unpublish, archive, restore, delete, check, claim, merge, import, undo, setting), which entity (listing, series, page, country, submission, setting, import, team), and a JSON diff.
- Nightly jobs write `user_email = 'system'`. Entries are never edited or deleted; "Undo" adds a new entry.

## Views

**`v_public_listings`**
- Everything the public site may show: published listings in live countries.
- Postponed and cancelled listings stay until their original date passes.
- Adds `path` (the permanent URL for editions), `country_name`, `venue_tz` (the listing's zone, else the country's), the "Usually…" hint, and `page_kind` (`automatic`, or `dedicated` when a published dedicated page exists for the listing or its series) with `dedicated_page_id`.

**`v_places`**
- Cities (`locality`) and regions (`admin_area`) with published listings in live countries, with total and upcoming counts. A city also carries the region it's in.
- Country-wide festivals aren't counted here, but the site shows them under every city and region of their country.
- A city with the same name as its country (Singapore) is skipped in search, because the country already covers it.
- "Popular:" in the finder is the top 4 cities by upcoming listings.

**`v_listing_freshness`**
- Gives each non-archived listing a `recheck_reason`, or NULL if it's fine. The reasons:
  - "Not checked yet"
  - "Source older than 30 days"
  - "Starts in N days" (starts within 42 days, not checked in the last 7)
  - "Expected dates — confirm"
  - "Dates not announced" (both: within 90 days, not checked in the last 14)
- This drives the Freshness column, the "Needs re-check" filter, the banner and the dashboard.

## Map link

A map link is built in code, never stored, unless `map_url` is set:
- **Country scope:** no link. The site shows "Across {country}".
- **`map_url` set:** use it as it is.
- **Latitude/longitude set:** `https://www.google.com/maps/search/?api=1&query={lat},{lng}`.
- **Otherwise:** `https://www.google.com/maps/search/?api=1&query={venue_name, street, locality, admin_area, postal_code, country name}`.
  - Leave out empty parts, the locality when it repeats the venue or the country name, and the region when it repeats the locality.
  - URL-encode the query.
- **On Apple devices,** the site rewrites the search link to `https://maps.apple.com/?q={same query}`.
- **Display text:**
  - venue (or area name), then the city unless it's already in the name or equals the country name;
  - then "Map ↗", which opens in a new tab.

## Common queries

```sql
-- Public list: one country, one month, one category, soonest first (TBA last).
-- :from / :to = first and last day of the NEXT occurrence of the picked month (e.g. Feb → 2027-02-01 … 2027-02-28),
-- worked out in code; pass NULL for "any time". Overlap test, so 17 Nov – 3 Jan shows in Nov, Dec and Jan.
SELECT * FROM v_public_listings
WHERE country_id = :country
  AND (:category IS NULL OR category_id = :category)
  AND (:from IS NULL
       OR (start_date IS NOT NULL AND start_date <= :to AND COALESCE(end_date, start_date) >= :from)
       OR (start_date IS NULL AND month_hint = CAST(strftime('%m', :from) AS INTEGER)))
ORDER BY start_date IS NULL, start_date, name;

-- Cities and regions for the finder (one country)
SELECT * FROM v_places WHERE country_id = :country AND upcoming > 0 ORDER BY upcoming DESC, name;

-- Listings in a city: its own listings plus country-wide festivals
SELECT * FROM v_public_listings
WHERE country_id = :country AND (locality = :city OR location_scope = 'country')
ORDER BY start_date IS NULL, start_date, name;

-- Spelling check for the Countries screen: city names that only differ by case, spaces or hyphens,
-- or by a trailing '-shi' / ' City'. Also compare with edit distance in code for typos.
WITH norm AS (
  SELECT country_id, locality,
         lower(replace(replace(replace(replace(locality, ' City', ''), '-shi', ''), ' ', ''), '-', '')) AS k
  FROM listings WHERE locality <> '' AND status <> 'archived')
SELECT country_id, k, group_concat(DISTINCT locality) AS spellings
FROM norm GROUP BY country_id, k HAVING COUNT(DISTINCT locality) > 1;

-- Events during a festival edition
SELECT * FROM v_public_listings WHERE festival_id = :festival_edition_id ORDER BY start_date;

-- Listings needing a re-check (dashboard / filter)
SELECT l.id, l.name, f.recheck_reason FROM v_listing_freshness f JOIN listings l USING (id)
WHERE f.recheck_reason IS NOT NULL ORDER BY f.days_to_start IS NULL, f.days_to_start;

-- Nightly job: editions that ended yesterday (venue date) and have no next edition yet
SELECT l.*, s.date_pattern, s.pattern_rule FROM listings l JOIN series s ON s.id = l.series_id
WHERE l.status = 'published' AND COALESCE(l.end_date, l.start_date) < date('now')
  AND NOT EXISTS (SELECT 1 FROM listings n WHERE n.series_id = l.series_id AND n.edition_year = l.edition_year + 1);
```

**Creating the next edition** (in the Worker, in one batch):
1. Insert a copy of the listing with `id = {series}-{year+1}` and `edition_year + 1`. Set `status` to `'draft'`, or `'published'` only for `fixed`.
2. Set the dates from the pattern (see the `series` table). Keep `kind`, `type_label`, category, address, cost and official link.
3. Copy the sources with `last_checked = NULL`.
4. Copy the times.
5. Write an `audit_log` row as `'system'`.
6. Events that were during the old edition aren't copied automatically. The admin asks whether to carry each one over.

## Sample data

`seed/sample_data.sql` is generated from the site's `js/data.js`. It contains:
- the 5 sample countries switched to live, with intros and sample photos (the countries themselves come from `0002`);
- the 8 categories with their drawings;
- 16 yearly series and 2 calendar date rows (Thaipusam 2027);
- the 18 published listings, with addresses (2 country-wide, 9 areas, 7 venues), times and sources;
- the default settings, two owner accounts (`aminorlab@gmail.com` and `hello@vivafolia.com`), and 4 saved replies.

It's for development and demos only:
- official links are site homepages, not exact event pages;
- country photo credits are placeholders;
- every listing must be re-checked before launch.
