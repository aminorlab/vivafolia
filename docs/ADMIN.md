# Vivafolia: database and admin spec

Read `CONTEXT.md` first (what Vivafolia is and its rules) and `DESIGN.md` (look and feel). This file covers the database, the admin portal, and the small public API. Keep it simple: one curator (plus a few helpers) entering and checking listings.

## Stack
- **Cloudflare Workers** (Astro with the Cloudflare adapter, Vue 3 islands, TypeScript) serving the public site, `/admin` and `/api`. Each admin screen is an Astro page with a Vue island calling `/api/admin/*`.
- **D1** (SQLite) as the only database. Migrations live in `/migrations` as numbered `.sql` files.
- **R2** for images: country photos, listing photos and dedicated page photos (only own, freely licensed or permitted photos, always credited).
- **Cloudflare Access** in front of `/admin/*` and `/api/admin/*`. No login system of our own. The app must still verify the `Cf-Access-Jwt-Assertion` header on every admin request and read the user's email from it (for the audit log), then check that email is in `team_members` (403 if not).
- **Cloudflare Turnstile** on the public forms.
- **Outgoing email** (form replies, Inbox replies and early-access emails, plus the monthly organiser report later; wording and template in `EMAILS.md`): a transactional email service called from the Worker, sending as `notifications@vivafolia.com` with `Reply-To: hello@vivafolia.com`, and SPF/DKIM set up. `hello@` is Angie's real inbox (Namecheap Private Email), so its MX records must stay as they are. The provider is Resend.
- Visitor country comes from `request.cf.country`; never store IP addresses.

## Database
The full schema, setup commands, views and common queries are in **`DATABASE.md`**. The SQL itself is `migrations/0001_initial.sql`, and sample data is `seed/sample_data.sql`.

In short:
- **Countries:** `countries`. There is no places table: cities and regions come from listing addresses (`v_places`).
- **Categories:** `categories`, the 8 drawings.
- **Yearly festivals and events:** `series` (date pattern), `calendar_dates` (official lunar and religious dates) and `listings` (one-offs and editions), with `listing_times` and `listing_sources`.
- **Inbox:** `report_links`, `submissions` and `submission_replies`.
- **Dedicated pages:** `dedicated_pages`, `page_sections` and `page_images`.
- **Stats rollups:** `stats_daily`, `lead_daily`, `search_daily`, `search_terms` and `source_daily` (where visits came from).
- **Admin:** `settings` and `audit_log`.
- **Views:** `v_public_listings` (what the site may show), `v_places` (cities and regions from addresses) and `v_listing_freshness` (re-check reasons).

## Validation (server-side, on save and publish)
- `one_line`: 20–120 characters, no line breaks.
- `type_label`: max 30 characters.
- `start_date` required unless `date_status = 'tba'`; `typical_month` required when it is (editions take it from the series).
- Times: `start_end` needs exactly one `listing_times` row; `sessions` needs two or more (all `days = 'all'`); `varies` needs a `days` label on every row; `all_day` and `tba` have none. An end time earlier than the start time means the next day; never ask for a separate date.
- An edition's `start_date` must fall in `edition_year` (or the next year for editions that start late in December).
- `change_status = 'cancelled'` or `'postponed'` needs a source checked today.
- `end_date` ≥ `start_date`.
- `festival_id` must reference a listing with `kind = 'festival'`, never itself.
- Location: only festivals can be `location_scope = 'country'`. When published, `area` needs a city or region, and `address` needs a venue name and city. Latitude and longitude go together. `map_url` is https.
- `official_url` and source URLs must be `https://`.
- **Publishing also requires:** at least one source, and a source checked within the last 60 days.
- Warn about possible duplicates (same country, start date within 3 days, and a similar name).
- `organiser_name`: empty, or 2–80 characters.
- Picture: at least 1200 px wide; alt text, credit and source required; a free licence or organiser's permission needs its note (licence + link, or who and when). Gallery photos on dedicated pages: at least 800 px wide, same rules.
- Dedicated page: publishing needs the listing published and the "I've read the whole page" tick.

## Admin screens (`/admin`)
Plain, fast, keyboard-friendly. Use the brand fonts and colours, but function over decoration.

1. **Dashboard:** before anything is published the numbers show 0 or "—" (no separate first-day screen or setup checklist). Page views in the last 30 days (links to Insights), counts by status and country; "Due for re-check" count with the five most urgent (opens Listings filtered); new submissions count; clicks to official sites in the last 30 days (top listings).
1a. **Insights:** site-wide stats for 30 days / 90 days / 12 months, filterable by destination. Visitors, page views, listings opened, clicks to official sites, % from abroad, page views per day; where travellers come from; where they're looking (share of listing views by country); how far ahead they plan (view date vs start date); how they use the search (which sentence word they open, months, categories picked, Use my location); **searches with no results** (demand to cover next); **how people found Vivafolia** (visits by source group: Search, AI assistants, Social, Your own links, Other sites, Unknown, plus top sources and campaigns; METRICS.md §3.13); **what each source does** (click rate, median days ahead, where they land); **festivals vs events** (clicks in total and per listing, the proof of equal billing); top listings with a Report link. Buttons: Download CSV, Make pitch pack (one-page summary for promoters and tourism boards, optionally for one destination).
2. **Listings:** one table for every festival and event, with search and filters (country, status, kind, month, due for re-check). Columns: name, country · city, dates, kind, status, freshness, page views (30 days), clicks out (30 days). The sidebar shows **All**, **Festivals** and **Events** as equal sub-items: each is simply this table filtered by kind. Standalone events and events during a festival both live under Events (filter: "During a festival / Standalone").
3. **Listing detail / editor** (one template for festivals and events): breadcrumb, kind + type + status, Update / Duplicate for next year / View on site; the freshness banner; then sections What (kind, name, type, category picker showing the drawings, "During a festival" for events, one-line with a live character count), When (date status, dates, times, repeats), Where (see 6a), Cost, organiser & link (cost as published, the free flag, official page, and an optional **Organiser**), Picture (see 3a), Sources (table with last checked and primary). Right column: live preview of the public row; **Listing page** (see 3b); **Performance** (last 30 days: seen in lists, page views, clicks out with rate, page views per day, rank among listings in the same country and month; festivals also show the total including their events); **Who's looking** (% from abroad, top visitor countries, median days ahead, Google searches that found it); **Organiser report** (Copy report link / Preview); recent activity; and Archive (for removal requests) / Delete (drafts only).
3a. **Picture** (optional; section in the listing editor and New listing):
   - **Upload:** JPG, PNG or WebP, landscape, at least 1200 px wide, up to 10 MB. The admin's browser resizes it (2400px longest side) and converts it to WebP before upload (Workers can't run image libraries like `sharp`); the Worker checks type, size and width and stores it in R2. Drag on the photo to set the focus point for cropping.
   - **Required with a photo:** alt text (what it shows), credit (shown under the photo), and where it's from: **My own photo**, **Free licence** (licence name and link required) or **Organiser's permission** (who and when required; keep their email in the Inbox).
   - A standing note: never copy a picture from the organiser's site or social media.
   - **No photo:** the listing page shows the category drawing, and the section shows that drawing as the fallback.
   - Replacing or removing a photo is recorded in the Audit log. Yearly editions carry the photo over to the next edition's draft.
3b. **Listing page card** (right column of the editor): every published listing has a public page at its permanent address (`/{country}/{series or listing id}`).
   - Shows **Automatic page** or **Dedicated page**, the address, View page, and an **"In search results"** preview: the title (`{Name} {year}: dates, times & map`) and description, both written automatically from the listing (dates, place, cost).
   - **Make a dedicated page** opens the dedicated page editor (5a). Once one exists, the button becomes **Edit dedicated page**.
4. **Re-checking (built into Listings, not a separate page):** a listing **needs re-check** when its primary source is older than 30 days; or it starts within 42 days and wasn't checked in the last 7; or its dates are `expected`/`tba`, it starts (or usually starts) within 90 days, and it wasn't checked in the last 14. In the Listings table this shows as a **Freshness** column (a terracotta reason like "Starts in 26 days", otherwise "Checked 2 days ago"), a **"Needs re-check · n"** filter, and an inline **Checked today** button. On a listing's detail page it shows as a banner at the top with "Open source" and "Checked today". The sidebar's Listings item carries the count badge.
4a. **Editions (yearly festivals and events):** a listing that returns every year belongs to a **series** with one permanent public URL (`/{country}/{series-slug}`), which always shows the current or next edition. The detail page shows an **edition switch** (e.g. 2026 · On now / 2027 · Draft / Past), the permanent URL, and an **Every year** section shared by all editions: date pattern (Same date every year / Weekday rule / Lunar or religious calendar / Organiser announces), "Usually…" text, usual month, and what will happen next.
   - **Next edition:** a nightly job creates it as a draft the day after an edition ends, copying name, category, address, link and sources (sources get `last_checked` cleared so the re-check rules flag it). Dates come from the pattern: `fixed` → Confirmed; `weekday_rule` → Expected; `calendar` → Expected, only if a `calendar_dates` row exists for that year (otherwise To be announced); `announced` → To be announced with "Usually…". It publishes automatically only for `fixed`; others wait for a check. The Dashboard lists "Ended: next edition needs dates".
   - **Past editions** card: years, dates and page views; shown publicly as "Past dates". The Performance card can compare with the previous edition at the same point.
   - **Events during a festival** link to a specific edition. When the next edition is created, ask whether to carry each event over as a draft.
   - "Duplicate for next year" is only offered for listings without a series; it offers "Make this a yearly series" instead.
4b. **Times:** the When section has a **Times** switch: All day / Start & end / Several sessions (e.g. light show at 19:45 and 20:45) / Varies by day (rows of days + from + to) / Not announced. Times are the venue's local time (country time zone, shown as a hint) and are never converted to the visitor's time zone. An end before the start means the next day, shown as "8 pm – 12:15 am (next day)". Optional last entry. Also on this section: **Mark as postponed** / **Mark as cancelled**.
5. **Festival detail** is the same template as any listing, plus an **"Events during this festival"** card listing its linked events (with their own freshness) and **"Add event during this festival"**, which pre-fills `festival_id`, country and address. Festivals get no extra prominence in the admin, matching the public rule.
5a. **Dedicated page editor** (Listings › {listing} › Dedicated page): a richer page that **replaces the automatic page at the same address** once published, so search rankings carry over. For yearly festivals it belongs to the series and is kept for every edition.
   - **Header:** Draft/Published, Preview, **Use the automatic page instead** (unpublish), **Publish page**.
   - **Page style:** Feature or Cinematic (`dedicated_pages.style`). Same blocks and content in either look, switchable any time.
   - **Blocks**, drag to reorder, each with a show/hide eye:
     - **Automatic** (from the listing, can't be edited here): Hero (the listing's photo, title, "Starts in N days" countdown, key facts, organiser, Official site ↗, Add to calendar, Share; thumbnails are the first 3 gallery photos), Festival week (day strip with other listings in the same region that overlap; only for listings up to 14 days long), Every year, Nearby (cards with each listing's own photo), and For organisers (always shown).
     - **Written by you:** Numbers ("At a glance": 3–5 big figures, each with a short label, plus the source they came from), Text, or Text + photo (up to 3 paragraphs, 800 characters, with one optional photo beside it), Places (sites or venues: name, where → Map ↗, what's there up to 320 characters, best-time tag, hours "from the listing" or your own text, optional photo), Tips (lead + text), Photos (gallery; each photo needs alt text, credit and source, as in 3a), Questions (the automatic "When is …?" plus your own).
     - "Add a block" adds Text, Text + photo, Numbers, Places, Tips, Photos or Questions.
     - **Photos on this page** card: every photo spot (hero, about, sites, gallery, nearby) and whether it's filled. Empty spots fall back to the category drawing.
   - **Right column:**
     - **Search:** optional page title (max 60) and description (max 155), empty = automatic, with a search-results preview.
     - **Before you publish:** the listing is published with a source checked in the last 60 days; every photo has alt text, credit and source; written in your own words; **"I've read the whole page"** tick. The tick is asked again when the listing's dates change, or after 6 months.
     - **Sources for this page** (the listing's sources count too).
     - **When the listing changes:** dates, times, cost and postponed/cancelled notices update the page by themselves; written blocks don't, which is why the re-read is asked for.
6. **Countries** (sidebar: Countries) is a list. Every country is already there (from `0002_countries.sql`), hidden until it's made live.
   - **Filters:**
     - Status tabs: **All / Live / Hidden**, with counts. The list opens on Live.
     - Region chips, showing only regions that have countries in the current tab, with counts.
     - **"Searched for · n"**: hidden countries that visitors searched for with no results, sorted by searches. It's a shortlist of where to add listings next.
     - A search box.
   - **Columns:** photo or leaf, name (plus drafts or no-result searches under it), region, time zone (plus "+n more zones" for countries with several), festivals · events, cities (from addresses), photo, Live/Hidden, and Open ›.
   - **Paging:** 15 per page, with Previous/Next and "Showing 1–15 of 241".
6b. **Country details** is its own page (Countries › Japan), opened from the list, not expanded below it.
   - **Header:** status, counts, the Live switch, View Country page, Show listings, Save. While a country is hidden, a **Show "Coming soon" page** switch sits beside Live (`countries.coming_soon`); going live turns it off.
   - **Separate numbered sections:**
     1. **Basics:** name, ISO code (fixed), page address, region, time zone (default for its listings; a note when the country has several).
     2. **Tile photo:** **required credit** and alt text, stored in R2, or the leaf fallback.
     3. **Country page:** intro, up to 160 characters, in our own words. The rest of the page is automatic.
     4. **Cities on Vivafolia:** read only, from addresses, with "Show listings". It also flags possible duplicate spellings with **Merge**, which rewrites `locality` on the affected listings and logs it.
   - **Right column:**
     - a Country page preview;
     - a **"Ready to be live"** checklist: at least 2 published listings, a time zone, a credited photo or the fallback, and an intro;
     - recent changes.
   - Hiding a country takes its page, tile and listings off the site. Nothing is deleted.
6a. **Where (in the listing editor):**
   - **Location switch:** Whole country (festivals only; disabled for events) / Area / Venue address.
   - **Fields:** country (from Countries), venue or area name, and for venues a street address (if known), line 2 and postal code; then city/town and state/province/region.
   - **City / town suggestions:** existing spellings in that country, with counts ("Singapore · 8 listings"), to keep cities consistent.
   - **Map link panel:** the link built from the address, "Test it", and "Paste a map link instead" (stored in `map_url`).
   - **Latitude/longitude:** optional, under "More". There's no geocoding service in v1, so there's no API cost.
7. **Inbox:** two panes. Left: messages filtered by status tabs (New / In progress / Done / Rejected) with type (Suggestion, Correction, Removal request, Claim, Early access), sender, subject and age; search. Right: the selected message with where it came from (site form or organiser report), the message, any link sent, the form's answers from `details` (what's wrong, reason, role, country), the linked listing, and actions by type:
   - **Correction:** a "Listed now / They say" table; "Open listing with this change" (opens the editor with the change filled in, not saved), Mark done, Reject.
   - **Suggestion:** checks (public link included, country is live, not already listed, flags blogs or non-official links); "Create draft from this" pre-fills name, address and link and links the draft to the message.
   - **Claim:** checks (sender's email domain matches the official site, came from an organiser report link, no other claim). "Approve claim" sets `claimed_at` and `claimed_by_email` on the listing, shows "Details confirmed by the organiser" publicly, moves their future messages to the top, and lets them ask for their report any time (send a fresh link with Copy report link). The monthly report email comes later (ROADMAP #2). "Ask for proof" when the domain doesn't match. Organisers still can't edit listings in v1.
   - **Removal request:** archive the listing, then reply; handle within 2 working days (shown as a due date). Done removals can be reopened or the listing restored.
   - **Early access:** no action needed. A small tally above the list shows how many people want each planned tool ("List it yourself 34 · Feature page 21 · …") and lets you download the list (subscribed only) as CSV for an announcement.
   Every message has a reply box with saved replies (EMAILS.md #6–11; sent from notifications@vivafolia.com with Reply-To hello@vivafolia.com, and stored with the message), an internal note, and a timeline.
7a. **New listing:** step 1 is "Paste the official event page" (https check, and not already used by another listing; nothing is fetched or copied). It becomes the official link and the primary source, checked today. Step 2 is the normal editor, autosaving as a draft, with a **"Before you publish"** checklist beside it (name/kind/type, category, one-line, when, venue, official link, source checked in 60 days, duplicates) and a live preview. Errors show next to each field and on the Publish button ("Publish · 2 to fix"), which stays disabled until they're fixed. TBA listings take a "Usually in" month. Other ways to start: duplicate a past listing for next year, create from an Inbox suggestion, import CSV. "No official page yet? Start blank" skips step 1.
8. **Import CSV:** three steps: Upload → Check → Import as drafts. Nothing is ever published by an import.
   - **Check step:** shows the file (name, rows, columns, encoding) and summary tiles (All, Ready, Warnings, Errors), which also filter the table below. Each row shows its check, the listing, where and when, and a message:
     - **Errors** skip the row unless fixed: impossible date, an event set to whole country, unknown category or country, missing required field, non-https link.
     - **Warnings** import, but the listing is flagged:
       - a possible duplicate (with "skip this row");
       - a new city spelling ("Use 'Chiang Mai' (2 listings)" or keep it);
       - a source older than 60 days.
     - **Yearly rows** (`yearly = yes`) join their series, or create one.
     - "Download errors as CSV" lets you fix them and re-upload.
   - **Action:** "Import N drafts". Each draft is linked to its import (`listings.import_id`), and the import is recorded in the Audit log.
   - **Files:** `import/vivafolia-import-template.csv` (header row only) and `import/vivafolia-import-example.csv` (7 rows covering every case: a country-wide festival, areas, venue addresses, an event during a festival in the same file, confirmed / expected / TBA dates, same-hours-daily / varies-by-day / not-announced times, and one-off vs yearly). Serve both from the Import screen's side panel. The example passes every check; use it as the importer's first test.
   - **File rules:** UTF-8 (accept a BOM, since Excel adds one), comma-separated, first row is the header. Column order doesn't matter, but names must match exactly; unknown columns are an error. Empty cells mean "not given".
   - **Columns** (template order):

     | Column | Required | Format and rules | Saved to |
     |---|---|---|---|
     | `kind` | yes | `festival` or `event` | `listings.kind` |
     | `name` | yes | as the organiser writes it, without the year | `name` (and `series.name` for yearly rows) |
     | `type_label` | yes | max 30, e.g. "Winter light-up" | `type_label` |
     | `category` | yes | one of `lights, street, heritage, cultural, music, fire, food, seasonal` | `category_id` |
     | `during_festival` | no | events only: the exact name of a festival already on Vivafolia or earlier in the same file, in the same country. For yearly festivals it links to the edition that overlaps the event's dates | `festival_id` |
     | `one_line` | yes | 20–120 characters, our own words, no line breaks | `one_line` |
     | `country` | yes | ISO code, lowercase, e.g. `jp` (must exist in `countries`; it can be hidden) | `country_id` |
     | `location` | yes | `country` (festivals only), `area` or `address` | `location_scope` |
     | `venue_name` | for `address` | venue, or the area's name for `area` ("Marina Bay") | `venue_name` |
     | `street` | no | street address as written locally | `street` |
     | `city` | for `address`; `area` needs `city` or `region` | city or town; checked against existing spellings in that country | `locality` |
     | `region` | no | state, province or prefecture | `admin_area` |
     | `postal_code` | no | | `postal_code` |
     | `date_status` | yes | `confirmed`, `expected` or `tba` | `date_status` |
     | `start_date` | unless `tba` | `YYYY-MM-DD`, a real date | `start_date` |
     | `end_date` | no | `YYYY-MM-DD`, not before `start_date`; leave empty for one day | `end_date` |
     | `usual_month` | when `tba` | `1`–`12` | `typical_month`, or `series.usual_month` for yearly rows |
     | `times` | no | see below; empty = not announced | `times_mode` + `listing_times` |
     | `cost` | no (needed to publish) | free text, e.g. "Free", "From ¥1,000". Starting with "Free" sets `is_free = 1` | `cost_text`, `is_free` |
     | `official_url` | yes | `https://`, the organiser's own page; must not be used by another listing | `official_url` |
     | `organiser` | no | 2–80 characters, shown as "Organised by …" | `organiser_name` |
     | `source_url` | yes | `https://`, where the facts came from (can be the same as `official_url`) | primary `listing_sources` row |
     | `last_checked` | yes | `YYYY-MM-DD`, not in the future; older than 60 days is a warning | `listing_sources.last_checked` |
     | `yearly` | no (default `no`) | `yes` or `no`. `yes` joins the series with the same name and country, or creates one (`date_pattern = 'announced'` until the curator sets it); `edition_year` is the year of `start_date`, or of the next `usual_month` for TBA rows | `series_id`, `edition_year` |

   - **`times` formats** (venue's local time, 24-hour; an end before the start means the next day):

     | Write | Means | `times_mode` |
     |---|---|---|
     | *(empty)* or `tba` | not announced yet | `tba` |
     | `all day` | open all day | `all_day` |
     | `16:30-22:00` | same hours every day | `start_end` |
     | `19:45-20:00; 20:45-21:00` | several sessions every day | `sessions` |
     | `5 Dec=16:00-22:00 \| 12 & 19 Dec=18:00-21:00` | different hours on different days: `label=time`, groups split by `\|`, sessions inside a group by `;` | `varies` (`listing_times.days` = the label) |

     A start with no end (`20:00`) is allowed and saves `end_time = NULL`.
   - **Side panel:** the template, an example file, the column help, and the list of checks.
9. **Audit log** (sidebar: Tools › Audit log; table `audit_log`): a permanent record of who changed what and when, newest first, grouped by day. It's for accountability, not for browsing: entries are only ever added, never edited or deleted.
   - **Filters:** search (listing, country or person), person, period, and type chips (All, Listings, Countries, Inbox, Imports, Settings, System jobs).
   - **Each row:** time, who (the person's email from their Cloudflare Access sign-in plus their role, or "System · Nightly job"), action tag, what (entity with a note), and "Show changes (n)".
   - **Show changes** expands the old → new values, with **Open listing** and **Undo this change**. Undo writes a new entry, because entries are never edited or deleted.
   - "Download CSV" and "Load more".
10. **Settings** (owner only; every change is logged) is one page with a section menu:
    - **Team:** people allowed in (owner or editor; editors can't change Settings), last signed in, Invite, Remove. It mirrors the Cloudflare Access policy.
    - **Categories:** the 8 drawings. Drag to reorder the category chips in search ("What are you into?") and rename labels. IDs are fixed. There's no Add (a new category needs a new drawing first), and a category that has listings can't be removed.
    - **Re-check rules:** 30 days; 42 days / 7; 90 days / 14, with a live "N listings need a re-check today".
    - **Publishing:** a source checked within 60 days; warn about duplicates; publish same-date yearly editions automatically.
    - **Inbox and replies:** removal reply deadline (2 working days) and saved replies (`{name}`, `{listing}` and `{change}` are filled in).
    - **Organiser reports:** link lifetime (30 days), the monthly email to claimed organisers (later, ROADMAP #2; shown switched off), and whether to show the ranking line.
    - **Email sender:** from name, from address (`notifications@vivafolia.com`), reply-to address (`hello@vivafolia.com`), SPF/DKIM/DMARC status, and "Send a test email".
    - **Google Search Console:** connect.
10a. **Pitch pack** (from Insights → "Make pitch pack"): a one-page summary for promoters, organisers and tourism boards.
   - **Options:** destination (all, or one country for a tourism board), "Prepared for", period, and which blocks to include (top listings, searches with no results, festivals vs events). Then Copy link or Download PDF.
   - **The page:**
     - a headline, plus a line on how Vivafolia works (free for travellers, official sources, festivals and events side by side, by date);
     - four big numbers: visitors, % from abroad, median days planning ahead, clicks to organisers;
     - where travellers come from, and how far ahead they plan;
     - what they look for (categories), and festivals vs events per listing;
     - the most viewed listings;
     - coverage ("Live in N countries…"), "Get listed, free" with contact details, and a how-we-count note.
   - Same numbers and rules as Insights (METRICS.md). It never shows anything the admin can't.
11. **Organiser report** (public page at `/r/{token}`, no login, `noindex`, expires after 30 days): the listing as travellers see it, the same 30-day numbers in plain language, where visitors come from, how far ahead they look, what they searched for, events during the festival, a "how we count" note, and "Is this yours?" with **Claim this listing** and **Suggest a correction** (both create an Inbox submission). Claimed listings show "Details confirmed by the organiser", and the organiser can ask for a fresh report link any time. Use it in outreach emails to organisers and promoters.

Sidebar order: Dashboard · Insights (→ Pitch pack) · Content (Listings [re-check count badge] → Festivals / Events, Countries) · People (Inbox) · Tools (Import CSV, Audit log) · Settings, View site, Sign out.

## Public pages
- **Listing page** (automatic, one per listing or series): `/{country-slug}/{series-id or listing-id}`, built from `v_public_listings`. Layout in DESIGN.md. Includes Event structured data (JSON-LD, `@type` Festival or Event) **only when the dates are confirmed**. `eventStatus` follows `change_status` (EventPostponed / EventCancelled). Canonical URL = the permanent address.
- **Dedicated page:** when `page_kind = 'dedicated'`, the same address renders the dedicated page instead.
- **Country page:** `/{country-slug}` for live countries only (hidden countries 404). Built from `countries` and `v_public_listings`; "Every year" uses `series.usually_text`; "On now" uses the venue's time zone. Layout in DESIGN.md. Adds an `ItemList` of its listing pages (JSON-LD).
- **Public forms:** `/contact`, with `?type=suggest|correct|claim|remove&listing={id}` or `?type=early&want=self,page,green,trip`. Sends to `POST /api/submissions`. Validation runs in the browser and again in the Worker (same rules): suggest needs a name and an https official link and a country; correct needs at least one "what's wrong" and the text; claim needs name, role, a valid email and the authority tick; remove needs a reason and an email (and text for "Something else"). The structured answers go in `submissions.details`.
- **List your event:** `/list-your-event`. Its buttons open `/contact?type=suggest` (with "Is it your event?" set to Yes), `/contact?type=claim`, and `/contact?type=early&want=…` (the "I'd use this" picks, pre-ticked).
- **Early access** submissions (`type = 'early'`) need an email and the opt-in tick. Every email to the list has an unsubscribe link that sets `submissions.unsubscribed_at`; the details are deleted by the next night's clean-up, within 2 working days.
- **Privacy and Terms:** `/privacy` and `/terms`, static pages. Fill in the highlighted wording before launch.
- **Coming soon:** a hidden country with `coming_soon = 1` serves `/{country-slug}` as the Coming soon page (`noindex`, not in the sitemap). Any other hidden country, and any unknown address, returns the 404 page with status 404.
- **Sitemap:** every listing page and Country page, plus `/list-your-event`, `/about`, `/privacy` and `/terms`, with `lastmod` = the newest of `updated_at` and the primary source's `last_checked`. Ping IndexNow on publish and on changes. Only pages that exist are listed: the static pages are added to the sitemap in the sprint that builds each one (S1 lists the home page, Country pages and listing pages). While `PRELAUNCH` is true, `/robots.txt` says `Disallow: /` and `/sitemap.xml` is a 404; both switch to the real files by themselves when it turns false.
- **Titles and descriptions:** automatic, e.g. "Sapporo Snow Festival 2027: dates, times & map"; dedicated pages can override them.

## Public API (read by the site; cached)
- `GET /api/listings?country=&place=&month=&category=&kind=&festival=`: published listings only, sorted by start date (TBA last), with the fields the site needs. Cache at the edge for 5 minutes; purge on publish.
- `GET /api/countries` (live countries, with intro and photo) and `GET /api/places` (from `v_places`): only live countries.
- `POST /api/e`: `{ t, listing_id?, value? }` where `t` is `visitor`, `pageview`, `impression` (listing scrolled into view, once per visit), `click` ("Official site ↗", then the browser follows the link), `tab`, `month`, `category`, `place`, `no_results` or `visit` (first page of a visit only). Every event also carries `p` (the page path) and `src` (`{ g, s, c, l }`: the visit's source group, source, campaign and landing path). The browser works `src` out once on the first page, from the referrer and the `utm_*` tags (METRICS.md §3.13, rules in `src/lib/sources.ts`), keeps it in `sessionStorage`, and the Worker only accepts tidy values. Send with `navigator.sendBeacon`. The Worker adds `request.cf.country` and the lead days, then calls `writeDataPoint()`; it never stores IP or user agent.
- `GET /r/{token}`: organiser report page (404 once expired).
- `POST /api/submissions`: `{ type, listing_id?, name?, email?, message, url?, details }` plus the Turnstile token (required). Rate-limit per IP in memory (don't store the IP). Returns the submission id, shown as the reference number. Claims whose email domain matches the listing's official site are flagged in the Inbox.

## Stats
- **Exact definitions of every metric are in `METRICS.md`.**
- **No cookies, no third-party trackers, no IDs.** Repeat counting is stopped in the browser (`sessionStorage` per visit; `localStorage` holds only today's date for daily visitors).
- **Storage:** Workers Analytics Engine for raw events (Workers Free includes 100,000 data points written and 10,000 read queries a day). A nightly Cron Trigger rolls yesterday into `stats_daily`, `lead_daily`, `search_daily` and `source_daily` in D1, which the admin reads. Expect one or two data points per page view, so the free tier covers roughly 50,000 page views a day.
- **Search terms:** connect Google Search Console for the domain and import top queries per listing page weekly into `search_terms`.
- **Counting:** one impression per listing per visit; page views and clicks per visit, so refreshes don't inflate numbers. Bots are filtered with `request.cf.botManagement` where available, otherwise by user-agent list.
- Numbers shown to organisers must be the same numbers the admin sees, rounded the same way. Never estimate or pad them.

## Rules the admin must protect
- In v1, ranking is **by date only**, with no "featured" or "boost" field. Paid visibility may come with organiser plans in v2 (to be designed). If it does, it must be clearly labelled as paid, and it never changes a listing's facts.
- Public wording stays "From [domain]" and "Official site ↗". Never "Hosted by" or "Book" for gathered listings.
- Never store organisers' long descriptions or their photos without written permission. Every photo records its credit and where it's from.

## Build order
The week-by-week plan is in `SPRINTS.md`. It keeps this order, except that CSV import comes earlier (Sprint 6, so real listings can be loaded in bulk) and the public forms come before stats.

1. Apply `migrations/0001_initial.sql`, load `seed/sample_data.sql` locally, and have the public site read from `/api/listings` (backed by `v_public_listings`) instead of `data.js`.
2. Cloudflare Access on `/admin`; Listings table + Listing editor with validation and preview; automatic listing pages (with sitemap and structured data); picture upload to R2.
3. Re-check rules (freshness column, filter, banner), festival detail, Countries.
4. Stats: `/api/e`, Analytics Engine, nightly rollup; dashboard numbers, Insights, Performance cards, organiser report links.
5. Public forms + Inbox, with the form-reply and Inbox emails (EMAILS.md #1–11).
6. CSV import, Audit log, Settings, Pitch pack, and dedicated pages.

## Done when
- A new listing can go from draft to published in under 2 minutes, and appears on the site within 5 minutes.
- An invalid listing can't be published, and the error says exactly which field to fix.
- Every published listing shows a source and a last-checked date.
- Signed-out visitors get the Cloudflare Access login at `/admin`, and admin API calls without a valid Access token return 401. A valid token whose email isn't in `team_members` returns 403: the Worker always checks both.
