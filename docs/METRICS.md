# Vivafolia: how each metric is derived

This file defines every number in the **organiser report** (`/r/{token}`). The same definitions apply to the **Performance** and **Who's looking** cards on a listing's admin page, and to **Insights**. Read `ADMIN.md` (the `/api/e` endpoint) and `DATABASE.md` (the stats tables) first.

The rule that matters most: **an organiser must be able to trust every number.** The report, the admin and the CSV export read the same rollup tables and use the same code. Never estimate, extrapolate, round up or pad a number. If there isn't enough data, say so instead.

---

## 1. Shared definitions

### Report period
- The report covers **30 complete days ending yesterday**, as UTC calendar days. Example: a report opened on 29 Nov 2026 covers 30 Oct – 28 Nov 2026.
- Today is never included, because the nightly rollup hasn't run for it yet.
- The heading shows the actual first and last day: "Listing report · 30 Oct – 28 Nov 2026".
- A report link always shows the latest 30 days when opened, not the days when the link was created.

### Visit
A **visit** is one browser tab session (`sessionStorage`), which ends when the tab closes. It is only used to stop repeat counting on the visitor's device. No ID leaves the browser for this; there are no cookies.

The client keeps a `sessionStorage` set of keys it has already sent (`pv:{listing_id}`, `imp:{listing_id}`, `clk:{listing_id}`) and doesn't send the same key twice in one visit. If `sessionStorage` is unavailable (private mode, blocked), fall back to an in-memory set for the page.

### Who is excluded
The Worker drops an event before it writes anything if any of these is true:
- **Bots.** `request.cf.botManagement.verifiedBot` is true or the bot score is below 30, where available. Otherwise, the user agent matches the bot list in `src/stats/bots.ts`, and any request with no user agent.
- **Prefetch.** The page request has `Sec-Purpose: prefetch` or `Purpose: prefetch`. The client also doesn't send events while `document.prerendering` is true.
- **Our own team.** Main method: a sticky opt-out in the browser. Visiting any page with `?nostats` sets `localStorage['vf.nostats']`, and from then on the client never sends stats events from that browser (`?stats` clears the flag). The admin's "View site" link adds `?nostats`, so it is set automatically. Nothing leaves the device, so the cookieless promise holds. As a second check, the Worker also drops any event whose request carries a valid Cloudflare Access token (`CF_Authorization` cookie). Don't rely on that cookie reaching public pages.
- **Unpublished or archived listings.** Events are only counted for listings with `status = 'published'` at the time of the event.

### Visitor country
- The visitor country is `request.cf.country`, stored as an uppercase ISO code.
- `XX` (unknown) and `T1` (Tor) are stored as `''` (unknown).
- An unknown country counts toward totals, but it is **left out of the numerator and the denominator of every country percentage**.
- Display names come from `Intl.DisplayNames(['en'], { type: 'region' })`.

### Listing local date
Dates that depend on the listing (lead time, "on now") use the listing country's time zone: `countries.tz`, e.g. `Asia/Singapore` or `Asia/Tokyo`. Stats days themselves are UTC.

### Display rules
- Counts use thousands separators: `1,240`.
- Percentages are whole numbers. Show `<1%` for a value above 0 that rounds to 0.
- A list of shares that should add to 100% (countries, lead-time buckets) uses **largest-remainder rounding**, so the shown values add up to exactly 100.
- A metric with no data shows `—`, never `0%`.
- **Minimum sample size:**
  - If a listing has **fewer than 20 page views** in the period, hide "From abroad", "Where they come from" and "How far ahead they look", and show "Not enough visits yet to show this".
  - If any single country would show **fewer than 3 page views**, fold it into "Other".
  - This avoids misleading percentages and avoids revealing individual visitors.

---

## 2. How events are collected

The browser sends `navigator.sendBeacon('/api/e', JSON)` with `{ t, listing_id?, value? }`. The Worker validates it, adds the country and the lead time, and writes **one Analytics Engine data point**:

| Field | Content |
|---|---|
| `index1` | `listing_id`, or `'site'` for non-listing events |
| `blob1` | event type: `pageview`, `impression`, `click`, `visitor`, `visit`, `tab`, `month`, `category`, `place`, `no_results` |
| `blob2` | `listing_id` or `''` |
| `blob3` | visitor country or `''` |
| `blob4` | `value` for finder events (`dates`, `dec`, `lights` for a category, `city:sapporo`, a search string), lowercased and trimmed to 60 characters |
| `blob5` | page path, without query string |
| `blob6` | the visit's source group (`search`, `ai`, `social`, `own`, `other`, `unknown`; 3.13) |
| `blob7` | the visit's source (`google`, `chatgpt`, a `utm_source` or a referring domain) |
| `blob8` | the visit's campaign (`utm_campaign`) or `''` |
| `blob9` | the visit's landing path |
| `double1` | lead days (see 3.6), or `-1` when not applicable |

`blob6`–`blob9` are worked out once, on the first page of the visit (3.13), kept in `sessionStorage['vf.src']` and sent with every later event in that visit.

**Counting from Analytics Engine must use `SUM(_sample_interval)`, never `COUNT()`.** Analytics Engine samples at high volume, and `_sample_interval` restores the true count.

**Nightly rollup:** a Cron Trigger runs at 00:30 UTC and processes yesterday (UTC). It writes D1 rows with `INSERT … ON CONFLICT DO UPDATE SET n = excluded.n`, so re-running it is safe. It writes four tables:
- `stats_daily` with `(day, listing_id, metric, visitor_country, n)`
- `lead_daily` with `(day, listing_id, lead_days, n)`
- `search_daily`
- `source_daily` with `(day, source_group, source, campaign, landing_path, visits, listings_seen, clicks_out)`: `visit`, `impression` and `click` events grouped by `blob6`–`blob9`

The report, admin and CSV read **only D1**, never Analytics Engine directly.

```sql
-- Analytics Engine SQL API, for one day
SELECT blob1 AS metric, blob2 AS listing_id, blob3 AS country, SUM(_sample_interval) AS n
FROM vivafolia_events
WHERE timestamp >= toDateTime('2026-11-28 00:00:00') AND timestamp < toDateTime('2026-11-29 00:00:00')
  AND blob1 IN ('pageview','impression','click','visitor')
GROUP BY metric, listing_id, country;

SELECT blob2 AS listing_id, toUInt32(double1) AS lead_days, SUM(_sample_interval) AS n
FROM vivafolia_events
WHERE timestamp >= toDateTime('2026-11-28 00:00:00') AND timestamp < toDateTime('2026-11-29 00:00:00')
  AND blob1 = 'pageview' AND double1 >= 0
GROUP BY listing_id, lead_days;
```

---

## 3. Report metrics, one by one

Below, `P` is the report period, `L` is the listing, and `PV(L)` is page views of `L` in `P`.

### 3.1 Seen in lists
Shown as "4,860 · times shown to travellers".

- **Event:** `impression`.
- **Trigger:** a listing row or festival card is at least **50% visible in the viewport for 1 continuous second** (IntersectionObserver with threshold `0.5`, plus a 1000 ms timer that is cancelled if the row leaves the viewport).
- **Where it counts:** any list on the site, i.e. the home results, "Festivals while you're there", place pages, month pages and "Events during this festival". It does not count the listing's own page.
- **Repeats:** once per listing per visit.

```sql
SELECT COALESCE(SUM(n),0) FROM stats_daily
WHERE listing_id = :id AND metric = 'impression' AND day BETWEEN :from AND :to;
```

### 3.2 Page views
Shown as "1,240 · opened your listing".

- **Event:** `pageview` with `listing_id`, sent when the listing's own page (`/{country}/{listing-slug}`) loads, whether from inside the site, Google or a shared link. The automatic page and a dedicated page share that address, so both count the same way; switching between them doesn't break the numbers.
- **Repeats:** once per listing per visit. Reloads and going back and forth do not add views.
- **Festivals:** a festival's page views are **its own page only**. Its events' views are shown separately (3.10).
- **Editions:** a series has one URL; a page view counts for the edition the page showed at that moment (the current or next one). "vs last edition" compares with the previous edition over the same number of days before its start date.

```sql
SELECT COALESCE(SUM(n),0) FROM stats_daily
WHERE listing_id = :id AND metric = 'pageview' AND day BETWEEN :from AND :to;
```

### 3.3 Clicks to your site
Shown as "96 · went to christmas.orchardroad.org".

- **Event:** `click`, sent when a visitor clicks "Official site ↗" for the listing, from its row in any list or from its own page.
- Send it with `sendBeacon` **before** the browser follows the link. Never delay the link, and never wrap or redirect the official URL.
- **Repeats:** once per listing per visit.
- The domain shown is the hostname of `listings.official_url`, without `www.`.
- A click on an event's link counts for that event, not for its festival.

### 3.4 Click rate (admin only)
Shown on the Performance card as "2.0% of times seen".

- **Formula:** `clicks ÷ seen in lists × 100`, shown with **one decimal**.
- Hidden when "seen in lists" is below 100.
- This is not shown in the organiser report, because it invites comparison without context.

### 3.5 From abroad
Shown as "59% · of page views".

```
abroad = page views where visitor_country ≠ listing's country AND visitor_country ≠ ''
known  = page views where visitor_country ≠ ''
From abroad = abroad ÷ known × 100   (whole number)
```

```sql
SELECT
  SUM(CASE WHEN visitor_country <> :listing_country THEN n ELSE 0 END) AS abroad,
  SUM(n) AS known
FROM stats_daily
WHERE listing_id = :id AND metric = 'pageview' AND visitor_country <> ''
  AND day BETWEEN :from AND :to;
```

The listing's country is `listings.country_id` in uppercase.

### 3.6 How far ahead they look
Shown as a four-bar breakdown plus "Median 12 days before it starts".

**Lead days** are worked out by the Worker for every listing `pageview`:
```
view_date  = today's date in the listing's time zone (countries.tz)
next_start = the start date of the listing's current or next occurrence:
             - one-off: start_date
             - repeating (recurrence set): the next occurrence on or after view_date
             - already running (start_date ≤ view_date ≤ end_date): view_date
             - postponed with new dates: the new start date; cancelled: no lead time (-1)
lead_days  = max(0, next_start − view_date) in whole days, capped at 365
```
- If the listing is `tba`, has no `start_date`, or has already ended, there is no lead time: `double1 = -1`, and the view is left out of this metric.
- An `expected` date counts as if confirmed.

**Buckets:** these are shares of the page views that have a lead time, with largest-remainder rounding.

| Label | lead_days |
|---|---|
| On now / this week | 0–7 |
| 1–4 weeks | 8–28 |
| 1–3 months | 29–90 |
| 3+ months | 91–365 |

**Median:** the weighted median of `lead_days` over `lead_daily` rows in `P`. Sort by `lead_days`, add up `n` until you reach half the total, and take that `lead_days`. If the total is even and the halfway point falls between two values, take the lower one.

**Wording:**
- Median ≥ 2: "Median N days before it starts".
- Median = 1: "Median 1 day before it starts".
- Median = 0: "Most look while it's on".

The sentence "Most travellers find it while planning, not on the day" only appears if the 0–7 bucket is under 50%.

### 3.7 Page views per day (chart)
- One bar per day in `P` (30 bars), with the value from `stats_daily` for `metric = 'pageview'` on that day. Days with no rows show as 0.
- **Peak:** the day with the highest value, drawn in Terracotta and labelled "Peak 17 Nov · 147". If two days tie, use the earlier one.
- Hover or focus on a bar shows "17 Nov: 147 page views".
- Provide the same data as a text alternative (`aria-label`) and in the CSV.

### 3.8 Ranking line
Shown as "The most viewed of 14 Singapore listings in December."

1. **Comparison month (M):** take the next 60 days after the report's last day. M is the calendar month in which the listing has the **most days** within that window. Use the listing's local dates; for repeating listings, count the days with an occurrence. If two months tie, pick the earlier one.
   - Example: Christmas on A Great Street (17 Nov – 3 Jan) has 2 days left in November and 31 in December, so M = December.
2. **Group (G):** published listings in the **same country** that have at least one day in M. TBA listings without dates are excluded. The listing itself is included.
3. **Rank:** order G by page views in `P`, highest first. Ties share a rank, and ties are broken by name only for display order.
4. **Wording:**
   - Rank 1: "The most viewed of N {country} listings in {Month}."
   - Otherwise: "Ranks Kth of N {country} listings in {Month}."
   - Hide the line if N < 5, or if the listing has no day in the next 60 days.

### 3.9 Where they come from
- Page views in `P` grouped by `visitor_country`, unknown excluded, as a share of known page views.
- Show the **top 4** countries. Everything else goes into "Other · k countries", where k is the number of distinct countries folded in.
- Countries with fewer than 3 page views always go into Other.
- Use largest-remainder rounding so the five rows add to 100%.
- The bar length is the share relative to the largest row.

### 3.10 Events during your festival
Only shown on festival reports.

- **Rows:** published listings with `festival_id = L.id`, sorted by start date.
- Each row shows that event's **page views** and **clicks** in `P` (3.2 and 3.3), with the event's own dates.
- Admin only: the festival's Performance card also shows "With its N events: X page views", which is the festival's page views plus the sum of its events' page views.
- Don't show that combined total in the report as the festival's own number.

### 3.11 What they searched for
Shown as up to 4 search phrases, plus "Google searches that led to your listing".

- **Source:** the Google Search Console Search Analytics API.
  - Dimensions: `query`, `page`.
  - Filter: `page` equals the listing's canonical URL.
  - Search type: web.
  - Imported weekly into `search_terms`.
- **Period:** the latest 28 days available. Search Console data runs 2–3 days behind, so this window can differ slightly from `P`. The card notes "Based on Google data up to {date}".
- **Selection:** queries with **at least 2 clicks**, sorted by clicks. Show the top 4, exactly as Google returns them (lowercase).
- Google hides rare queries for privacy, so these are never complete; don't say "all searches".
- Hide the card if fewer than 2 queries qualify.

### 3.12 Listing last checked
This appears in the footnote as "Listing last checked against {domain} on {date}": the newest `listing_sources.last_checked` among the listing's sources, with the primary source's domain.

### 3.13 Where visits come from (admin only)
Shown in Insights as "How people found Vivafolia" and "What each source does". Not in organiser reports.

- **When:** on the first page of a visit (no `sessionStorage['vf.src']` yet), the browser reads `document.referrer` (only the host is used) and the `utm_source`, `utm_medium` and `utm_campaign` query parameters, then sends one `visit` event. Nothing is stored about the person, and there are no cookies.
- **Classify, first match wins** (lists live in one config file, e.g. `src/lib/sources.ts`, so new AI apps can be added):
  1. **`utm_source` is present:** lowercase it and strip `www.`. If it names a known search, AI or social source (e.g. `chatgpt.com` → AI assistants / `chatgpt`), use that group. Otherwise it's **Your own links**, with source = `utm_source` and campaign = `utm_campaign`.
  2. **The referrer is a known host:**
     - **AI assistants** (check before search, since Gemini is on google.com): `chatgpt.com`, `chat.openai.com`, `perplexity.ai`, `gemini.google.com`, `copilot.microsoft.com`, `claude.ai`, `you.com`.
     - **Search:** `google.*`, `bing.com`, `duckduckgo.com`, `search.yahoo.*`, `yahoo.co.jp`, `naver.com`, `yandex.*`, `baidu.com`, `ecosia.org`.
     - **Social:** `instagram.com`, `facebook.com` (incl. `l.` and `m.`), `t.co`, `x.com`, `threads.net`, `tiktok.com`, `reddit.com`, `xiaohongshu.com`, `pinterest.*`, `youtube.com`, `line.me`.
  3. **Any other referrer:** **Other sites**, source = the domain (e.g. `visitsingapore.com`). Vivafolia's own domain never starts a new visit.
  4. **No referrer and no tags:** **Unknown**. Expect this to be large: many apps and some AI answers (e.g. Google AI Mode) hide the referrer.
- **Your own links:** tag every link you share as `?utm_source={channel}&utm_campaign={what}`, e.g. `instagram-bio`, `newsletter`, `pitch-pack` / `pitch-pack-dec`. Pitch pack and organiser report links are tagged automatically.
- **Numbers:** visits = `visit` events; click rate = `clicks_out ÷ listings_seen` per group; "plan ahead" = median lead days (3.6) of listing page views in visits from that group; "land on" = the most common `landing_path` type (home, listing page, country page).
- **Show** groups and sources as shares of visits with largest-remainder rounding (adds to 100). Sources under 1% fold into "Other".
- Search terms and AI-answer appearances aren't in these events: they come from Google Search Console (`search_terms`) and Bing Webmaster Tools (read there).

---

## 4. Insights and the dashboard (admin only)

These use the same events and rules.

- **Visitors:** daily unique browsers, summed over the days in `P`. The same person on two days counts twice, and the tooltip says "Unique per day, added up".
  - **Event:** `visitor`. On page load, the client compares `localStorage['vf.day']` with today's UTC date. If they differ, it sends `visitor` and stores the date.
  - No IP, hash or ID is sent or stored, and there are no cookies.
  - Browsers that block storage send `visitor` once per page load, so the count may run slightly high. Note this in the tooltip.
- **Page views (site-wide):** all `pageview` events, including home, place, month and listing pages (`listing_id = ''` for non-listing pages).
- **Listings opened:** the sum of listing page views (3.2). "% of page views" is listings opened ÷ site page views.
- **Clicks to official sites:** the sum of 3.3 over all listings. "1 in N visitors" is visitors ÷ clicks, rounded to the nearest whole number.
- **From abroad (site):** listing page views where `visitor_country ≠ listings.country_id`, divided by listing page views with a known country. Non-listing pages are left out. Labelled "of listing views".
- **Where they're looking:** listing page views grouped by `listings.country_id`.
- **Search use** (the landing page's sentence):
  - **Sentence words:** `tab` events with `value` = `what`, `where` or `when`, once per visit per word, as a share of searches. Tapping **Use my location** sends `tab` with `value` = `locate` (the coordinates are never sent).
  - **Months and categories:** `month` and `category` events, counted each time a chip is turned on.
- **Searches with no results:** `no_results` events, sent when a place search returns 0 suggestions after the visitor stops typing for 800 ms, with `value` = the normalised query.
  - Group values that are the same after trimming and lowercasing.
  - Show only values with at least 5 searches in `P`.
- **Festivals vs events:** clicks (3.3) summed by `listings.kind` over listings published at any time in `P`. "Per listing" divides by the number of such listings of each kind.
- **Changes vs the previous period:** `(this − previous) ÷ previous`, where the previous period is the 30 days before `P`. Hide the change if the previous value is below 50.

## 5. Tests to write
- A reload, or going back and forth, within one visit adds no page view, impression or click.
- Events from a request with `CF_Authorization`, a bot user agent or `Sec-Purpose: prefetch` are not written.
- Visiting with `?nostats` sets the `localStorage` flag and the client then sends no events, on later pages too; `?stats` clears it. The admin's "View site" link adds `?nostats`.
- Lead days:
  - an ongoing listing gives 0;
  - a repeating weekly event gives days to the next occurrence;
  - TBA gives `-1`;
  - lead days are computed in the listing's time zone (a view at 23:30 UTC on the 28th is the 29th in Singapore).
- Largest-remainder rounding always adds to 100.
- Under 20 page views hides the audience cards; a country under 3 page views folds into Other.
- Ranking: the comparison month for a listing spanning 17 Nov – 3 Jan, viewed on 29 Nov, is December.
- Re-running the nightly rollup for the same day leaves the totals unchanged.
- Report and admin card show identical numbers for the same listing and period.
- Visit sources: `?utm_source=chatgpt.com` → AI assistants; referrer `gemini.google.com` → AI assistants, not Search; referrer `www.google.co.jp` → Search; `?utm_source=instagram-bio&utm_campaign=dec` → Your own links; no referrer and no tags → Unknown; a second page in the same visit sends no `visit` event.
