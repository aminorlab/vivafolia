-- Vivafolia v1 — initial schema (Cloudflare D1 / SQLite)
-- Apply:  npx wrangler d1 migrations apply vivafolia --local   (then --remote)
-- Not applied anywhere yet, so this file is still edited in place. After the first --remote apply, changes go in 0002_*.sql.
-- Rules:  drafts may be incomplete; the CHECKs marked "published" only bite when status = 'published'.
--         All dates are 'YYYY-MM-DD'. All times are 'HH:MM' in the venue's local time (never UTC).
--         Timestamps (created_at etc.) are ISO-8601 UTC, e.g. '2026-11-29T07:30:00Z'.

-- ───────────────────────── Countries ─────────────────────────
CREATE TABLE countries (
  id            TEXT PRIMARY KEY CHECK (id GLOB '[a-z][a-z]'),   -- ISO 3166-1 alpha-2, lowercase
  slug          TEXT NOT NULL UNIQUE,                              -- used in URLs: 'singapore', 'south-korea'
  name          TEXT NOT NULL,
  region        TEXT NOT NULL,                                     -- picker group: 'Southeast Asia', 'East Asia'
  tz            TEXT NOT NULL,                                     -- IANA zone, e.g. 'Asia/Singapore'
  image_key     TEXT,                                              -- R2 key; NULL = leaf fallback
  image_credit  TEXT,
  image_alt     TEXT,
  intro         TEXT NOT NULL DEFAULT '' CHECK (length(intro) <= 160),  -- Country page intro, in our own words
  is_live       INTEGER NOT NULL DEFAULT 0 CHECK (is_live IN (0,1)),
  coming_soon   INTEGER NOT NULL DEFAULT 0 CHECK (coming_soon IN (0,1)),  -- hidden country shows a "Coming soon" page instead of a 404
  sort          INTEGER NOT NULL DEFAULT 0,
  CHECK (image_key IS NULL OR (image_credit IS NOT NULL AND image_alt IS NOT NULL)),
  CHECK (is_live = 0 OR coming_soon = 0)                           -- going live clears it
);

-- There is no places table: cities and regions come from listing addresses (see v_places).


-- ───────────────────────── Categories ─────────────────────────
CREATE TABLE categories (                                          -- the 8 drawn categories; also the "What are you into?" filter
  id     TEXT PRIMARY KEY,                                         -- lights, street, heritage, cultural, music, fire, food, seasonal
  label  TEXT NOT NULL,
  sort   INTEGER NOT NULL,
  bg     TEXT NOT NULL CHECK (length(bg) = 7 AND substr(bg, 1, 1) = '#' AND substr(bg, 2) NOT GLOB '*[^0-9A-Fa-f]*'),
  ink    TEXT NOT NULL,                                            -- '#244B50' on light backgrounds, '#FFFFFF' on dark
  svg    TEXT NOT NULL                                             -- inner SVG for viewBox 0 0 48 48
);

-- ───────────────────────── Yearly series ─────────────────────────
CREATE TABLE series (                                              -- a festival or event that comes back every year
  id            TEXT PRIMARY KEY,                                  -- slug without year: 'sapporo-snow-festival'
  country_id    TEXT NOT NULL REFERENCES countries(id),            -- permanent URL: /{countries.slug}/{series.id}
  date_pattern  TEXT NOT NULL CHECK (date_pattern IN ('fixed','weekday_rule','calendar','announced')),
  pattern_rule  TEXT,                                              -- fixed: 'MM-DD' or 'MM-DD/MM-DD'; weekday_rule: RRULE
  usually_text  TEXT NOT NULL,                                     -- 'Usually early February'
  usual_month   INTEGER NOT NULL CHECK (usual_month BETWEEN 1 AND 12),
  created_at    TEXT NOT NULL,
  CHECK (date_pattern NOT IN ('fixed','weekday_rule') OR pattern_rule IS NOT NULL)
);

CREATE TABLE calendar_dates (                                      -- lunar/religious dates, copied from an official source; never computed
  series_id   TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  year        INTEGER NOT NULL,
  start_date  TEXT NOT NULL,
  end_date    TEXT,
  source_url  TEXT NOT NULL CHECK (source_url LIKE 'https://%'),
  entered_by  TEXT NOT NULL,
  entered_at  TEXT NOT NULL,
  PRIMARY KEY (series_id, year)
);

-- ───────────────────────── Listings ─────────────────────────
CREATE TABLE listings (                                            -- a one-off listing, or one edition of a series
  id                TEXT PRIMARY KEY,                              -- 'sapporo-snow-festival-2027'
  series_id         TEXT REFERENCES series(id),
  edition_year      INTEGER,
  kind              TEXT NOT NULL CHECK (kind IN ('festival','event')),
  name              TEXT NOT NULL,
  type_label        TEXT NOT NULL DEFAULT '' CHECK (length(type_label) <= 30),
  category_id       TEXT REFERENCES categories(id),
  festival_id       TEXT REFERENCES listings(id),                  -- "During [festival]": a festival edition
  one_line          TEXT NOT NULL DEFAULT '' CHECK (length(one_line) <= 120 AND instr(one_line, char(10)) = 0),
  country_id        TEXT NOT NULL REFERENCES countries(id),
  -- Where: standard address fields. Cities/regions on the site are derived from locality / admin_area.
  location_scope    TEXT NOT NULL DEFAULT 'address' CHECK (location_scope IN ('country','area','address')),
                    -- country: whole country, festivals only ("Across Singapore")
                    -- area:    a city, district or street, no single venue ("Orchard Road, Singapore")
                    -- address: a specific venue
  venue_name        TEXT NOT NULL DEFAULT '',                      -- 'Gardens by the Bay' / area name 'Orchard Road'
  street            TEXT NOT NULL DEFAULT '',                      -- address line 1, if known: '18 Marina Gardens Drive'
  street2           TEXT NOT NULL DEFAULT '',                      -- address line 2
  locality          TEXT NOT NULL DEFAULT '',                      -- city / town: 'Sapporo'
  admin_area        TEXT NOT NULL DEFAULT '',                      -- state / province / prefecture: 'Hokkaido'
  postal_code       TEXT NOT NULL DEFAULT '',
  latitude          REAL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude         REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  map_url           TEXT NOT NULL DEFAULT '',                      -- optional: a pasted Google/Apple Maps link that beats the generated one
  tz                TEXT,                                          -- only when the venue's zone differs from the country's
  date_status       TEXT NOT NULL DEFAULT 'tba' CHECK (date_status IN ('confirmed','expected','tba')),
  start_date        TEXT,
  end_date          TEXT,                                          -- NULL = single day
  typical_month     INTEGER CHECK (typical_month BETWEEN 1 AND 12),-- one-offs with tba dates; editions use series.usual_month
  times_mode        TEXT NOT NULL DEFAULT 'all_day' CHECK (times_mode IN ('all_day','start_end','sessions','varies','tba')),
  recurrence        TEXT,                                          -- weekly/monthly repeats: RRULE, e.g. 'FREQ=WEEKLY;BYDAY=FR,SA'
  change_status     TEXT NOT NULL DEFAULT 'none' CHECK (change_status IN ('none','postponed','cancelled')),
  rescheduled_from  TEXT,                                          -- original start_date of a postponed listing
  when_override     TEXT,                                          -- optional display text
  cost_text         TEXT NOT NULL DEFAULT '',
  is_free           INTEGER NOT NULL DEFAULT 0 CHECK (is_free IN (0,1)),
  official_url      TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  organiser_name    TEXT CHECK (organiser_name IS NULL OR length(organiser_name) BETWEEN 2 AND 80),
                                                                   -- optional: shown as "Organised by …"
  -- Picture for the listing page (R2). Empty = the category drawing is used instead.
  image_key         TEXT,                                          -- R2 key, e.g. 'listings/sapporo-snow-festival-2027/7f3a.webp'
  image_w           INTEGER,
  image_h           INTEGER,
  image_alt         TEXT NOT NULL DEFAULT '',                      -- what the picture shows, for screen readers
  image_credit      TEXT NOT NULL DEFAULT '',                      -- shown under the picture: 'Photo: Angie'
  image_source      TEXT CHECK (image_source IN ('own','licence','permission')),
  image_source_note TEXT NOT NULL DEFAULT '',                      -- licence name + link, or who gave permission and when
  claimed_at        TEXT,
  claimed_by_email  TEXT,
  import_id         INTEGER REFERENCES imports(id),               -- set when the listing came from a CSV import
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  published_at      TEXT,

  CHECK ((series_id IS NULL) = (edition_year IS NULL)),
  CHECK (series_id IS NULL OR recurrence IS NULL),                 -- yearly editions don't also repeat weekly
  CHECK (festival_id IS NULL OR festival_id <> id),
  CHECK (start_date IS NULL OR start_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  CHECK (end_date IS NULL OR (start_date IS NOT NULL AND end_date >= start_date)),
  CHECK (official_url = '' OR official_url LIKE 'https://%'),
  CHECK ((claimed_at IS NULL) = (claimed_by_email IS NULL)),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (map_url = '' OR map_url LIKE 'https://%'),
  CHECK (location_scope <> 'country' OR kind = 'festival'),        -- only festivals can be country-wide
  CHECK (image_key IS NULL OR (image_alt <> '' AND image_credit <> '' AND image_source IS NOT NULL
         AND image_w >= 1200 AND image_h > 0
         AND (image_source = 'own' OR image_source_note <> ''))),  -- licence / permission must say which
  -- published listings must be complete
  CHECK (status <> 'published' OR (
        length(one_line) >= 20 AND type_label <> '' AND category_id IS NOT NULL
    AND cost_text <> '' AND official_url LIKE 'https://%'
    AND (date_status = 'tba' OR start_date IS NOT NULL)
    AND (date_status <> 'tba' OR typical_month IS NOT NULL OR series_id IS NOT NULL)
    AND (location_scope <> 'area'    OR locality <> '' OR admin_area <> '')
    AND (location_scope <> 'address' OR (venue_name <> '' AND locality <> ''))))
);
CREATE INDEX listings_public   ON listings(status, country_id, start_date);
CREATE INDEX listings_festival ON listings(festival_id);
CREATE INDEX listings_locality ON listings(country_id, admin_area, locality);
CREATE UNIQUE INDEX listings_edition ON listings(series_id, edition_year) WHERE series_id IS NOT NULL;

-- "During a festival" must point at a festival
CREATE TRIGGER listings_festival_kind_ins BEFORE INSERT ON listings
WHEN NEW.festival_id IS NOT NULL AND (SELECT kind FROM listings WHERE id = NEW.festival_id) IS NOT 'festival'
BEGIN SELECT RAISE(ABORT, 'festival_id must reference a listing with kind = festival'); END;
CREATE TRIGGER listings_festival_kind_upd BEFORE UPDATE OF festival_id ON listings
WHEN NEW.festival_id IS NOT NULL AND (SELECT kind FROM listings WHERE id = NEW.festival_id) IS NOT 'festival'
BEGIN SELECT RAISE(ABORT, 'festival_id must reference a listing with kind = festival'); END;
-- an edition's country must match its series
CREATE TRIGGER listings_series_country_ins BEFORE INSERT ON listings
WHEN NEW.series_id IS NOT NULL AND (SELECT country_id FROM series WHERE id = NEW.series_id) IS NOT NEW.country_id
BEGIN SELECT RAISE(ABORT, 'an edition must be in the same country as its series'); END;

CREATE TABLE listing_times (                                       -- empty for all_day and tba
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id  TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  days        TEXT NOT NULL DEFAULT 'all',                         -- 'all', or a label for 'varies': '24 & 31 Dec'
  start_time  TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  end_time    TEXT CHECK (end_time IS NULL OR end_time GLOB '[0-2][0-9]:[0-5][0-9]'),   -- earlier than start = next day
  last_entry  TEXT CHECK (last_entry IS NULL OR last_entry GLOB '[0-2][0-9]:[0-5][0-9]'),
  sort        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX listing_times_listing ON listing_times(listing_id, sort);

CREATE TABLE listing_sources (                                     -- where each fact came from
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id    TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  url           TEXT NOT NULL CHECK (url LIKE 'https://%'),
  domain        TEXT NOT NULL,                                     -- shown as "From {domain}"
  note          TEXT,                                              -- 'dates, venue'
  last_checked  TEXT CHECK (last_checked IS NULL OR last_checked GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  is_primary    INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1))
);
CREATE INDEX listing_sources_listing ON listing_sources(listing_id);
CREATE UNIQUE INDEX listing_sources_one_primary ON listing_sources(listing_id) WHERE is_primary = 1;

-- ---------------------------------------------------------------------------
-- Dedicated pages: a richer, hand-written page that replaces the automatic
-- listing page at the SAME URL. Attached to a series (yearly; carries over to
-- every edition) or to a one-off listing. Draft until published; unpublishing
-- brings the automatic page back.
-- ---------------------------------------------------------------------------
CREATE TABLE dedicated_pages (
  id            INTEGER PRIMARY KEY,
  series_id     TEXT UNIQUE REFERENCES series(id),
  listing_id    TEXT UNIQUE REFERENCES listings(id),
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  style         TEXT NOT NULL DEFAULT 'feature' CHECK (style IN ('feature','cinematic')),   -- the page's look; same blocks either way
  seo_title     TEXT NOT NULL DEFAULT '' CHECK (length(seo_title) <= 60),        -- '' = automatic
  seo_description TEXT NOT NULL DEFAULT '' CHECK (length(seo_description) <= 155),
  last_reviewed TEXT,                                                -- when the curator last re-read the whole page
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  published_at  TEXT,
  CHECK ((series_id IS NULL) <> (listing_id IS NULL))               -- exactly one
);

CREATE TABLE page_sections (                                       -- ordered blocks of a dedicated page
  id         INTEGER PRIMARY KEY,
  page_id    INTEGER NOT NULL REFERENCES dedicated_pages(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('stats','intro','places','plan','gallery','faq')),
  title      TEXT NOT NULL DEFAULT '',                               -- '' = default heading for the kind
  body       TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(body)),    -- shape per kind, see DATABASE.md
  visible    INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  UNIQUE (page_id, position)
);

CREATE TABLE page_images (                                          -- photos for the gallery block
  id          INTEGER PRIMARY KEY,
  page_id     INTEGER NOT NULL REFERENCES dedicated_pages(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  r2_key      TEXT NOT NULL,
  w           INTEGER NOT NULL CHECK (w >= 800),
  h           INTEGER NOT NULL CHECK (h > 0),
  alt         TEXT NOT NULL CHECK (alt <> ''),
  credit      TEXT NOT NULL CHECK (credit <> ''),
  source      TEXT NOT NULL CHECK (source IN ('own','licence','permission')),
  source_note TEXT NOT NULL DEFAULT '',
  caption     TEXT NOT NULL DEFAULT '' CHECK (length(caption) <= 120),
  CHECK (source = 'own' OR source_note <> ''),
  UNIQUE (page_id, position)
);


-- ───────────────────────── Inbox ─────────────────────────
CREATE TABLE report_links (                                        -- private organiser report links
  token       TEXT PRIMARY KEY CHECK (length(token) >= 22),
  listing_id  TEXT NOT NULL REFERENCES listings(id),
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

CREATE TABLE submissions (                                         -- suggestions, corrections, removal requests, claims, organiser early access
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  type              TEXT NOT NULL CHECK (type IN ('suggest','correct','remove','claim','early')),
  listing_id        TEXT REFERENCES listings(id),
  name              TEXT,
  email             TEXT,
  message           TEXT NOT NULL,
  url               TEXT,                                          -- suggest: official page; correct: where to check it
  details           TEXT CHECK (details IS NULL OR json_valid(details)),
                    -- the form's structured answers (DATABASE.md): suggest {"country","country_other","city","when","is_organiser"},
                    -- correct {"wrong":["Dates","Times"]}, claim {"role","confirmed_authority":true}, remove {"reason":"organiser|ended|private|other"},
                    -- early {"features":["List it yourself",…],"organisation","opt_in":true}
  source            TEXT NOT NULL DEFAULT 'site' CHECK (source IN ('site','report')),
  report_token      TEXT REFERENCES report_links(token),
  status            TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','done','rejected')),
  draft_listing_id  TEXT REFERENCES listings(id),                  -- set by "Create draft from this"
  internal_note     TEXT,
  created_at        TEXT NOT NULL,
  handled_by        TEXT,
  handled_at        TEXT,
  unsubscribed_at   TEXT,                                          -- early access: set when they leave the list; no more emails
  CHECK (type IN ('suggest','early') OR listing_id IS NOT NULL),
  CHECK (type NOT IN ('claim','remove','early') OR email IS NOT NULL),
  CHECK (type <> 'claim' OR name IS NOT NULL),
  CHECK (url IS NULL OR url LIKE 'https://%')
);
CREATE INDEX submissions_status ON submissions(status, created_at);

CREATE TABLE submission_replies (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id  INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  body           TEXT NOT NULL,
  sent_by        TEXT NOT NULL,
  sent_at        TEXT NOT NULL
);

-- ───────────────────────── Stats (rollups from Analytics Engine; see METRICS.md) ─────────────────────────
CREATE TABLE stats_daily (
  day              TEXT NOT NULL,                                  -- UTC day
  listing_id       TEXT NOT NULL DEFAULT '',                       -- '' = site-wide
  metric           TEXT NOT NULL CHECK (metric IN ('visitor','pageview','impression','click')),
  visitor_country  TEXT NOT NULL DEFAULT '',                       -- uppercase ISO or '' (unknown)
  n                INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (day, listing_id, metric, visitor_country)
);
CREATE INDEX stats_daily_listing ON stats_daily(listing_id, metric, day);

-- Where visits came from (METRICS.md §3.13). One row per day × source × landing page. No cookies:
-- classified once per visit from document.referrer + utm_ tags on the first page of the visit.
CREATE TABLE source_daily (
  day            TEXT NOT NULL,
  source_group   TEXT NOT NULL CHECK (source_group IN ('search','ai','social','own','other','unknown')),
  source         TEXT NOT NULL DEFAULT '',                         -- 'google', 'chatgpt', 'instagram', a utm_source, or a referring domain
  campaign       TEXT NOT NULL DEFAULT '',                         -- utm_campaign, e.g. 'pitch-pack-dec'
  landing_path   TEXT NOT NULL DEFAULT '/',                        -- first page of the visit, without query string
  visits         INTEGER NOT NULL CHECK (visits >= 0),
  listings_seen  INTEGER NOT NULL DEFAULT 0 CHECK (listings_seen >= 0),
  clicks_out     INTEGER NOT NULL DEFAULT 0 CHECK (clicks_out >= 0),
  PRIMARY KEY (day, source_group, source, campaign, landing_path)
);

CREATE TABLE lead_daily (
  day         TEXT NOT NULL,
  listing_id  TEXT NOT NULL,
  lead_days   INTEGER NOT NULL CHECK (lead_days BETWEEN 0 AND 365),
  n           INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (day, listing_id, lead_days)
);

CREATE TABLE search_daily (
  day    TEXT NOT NULL,
  kind   TEXT NOT NULL CHECK (kind IN ('tab','month','category','place','no_results')),
  value  TEXT NOT NULL,
  n      INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (day, kind, value)
);

CREATE TABLE search_terms (                                        -- Google Search Console, imported weekly
  listing_id  TEXT NOT NULL,
  week        TEXT NOT NULL,                                       -- Monday of the week, 'YYYY-MM-DD'
  query       TEXT NOT NULL,
  clicks      INTEGER NOT NULL CHECK (clicks >= 0),
  PRIMARY KEY (listing_id, week, query)
);

-- ───────────────────────── Admin ─────────────────────────
CREATE TABLE settings (                                            -- editable in Settings (owner only)
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

CREATE TABLE team_members (                                        -- who may use the admin; mirrors the Cloudflare Access policy
  email       TEXT PRIMARY KEY CHECK (email LIKE '%_@_%'),
  role        TEXT NOT NULL CHECK (role IN ('owner','editor')),    -- editors can do everything except Settings
  invited_by  TEXT,
  created_at  TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE saved_replies (                                       -- Inbox reply templates; {name}, {listing}, {change} are filled in
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  title  TEXT NOT NULL,
  body   TEXT NOT NULL,
  sort   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE imports (                                             -- one row per CSV import; drafts point back here
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  filename       TEXT NOT NULL,
  rows_total     INTEGER NOT NULL,
  rows_imported  INTEGER NOT NULL,
  rows_skipped   INTEGER NOT NULL,
  report         TEXT CHECK (report IS NULL OR json_valid(report)),   -- per-row checks: [{"row":4,"level":"error","field":"start_date","message":"…"}]
  created_by     TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_email  TEXT NOT NULL,                                       -- from the Cloudflare Access token, or 'system' for jobs
  action      TEXT NOT NULL CHECK (action IN ('create','update','publish','unpublish','archive','restore','delete','check','claim','merge','import','undo','setting')),
  entity      TEXT NOT NULL,                                       -- 'listing', 'series', 'page', 'country', 'submission', 'setting', 'import', 'team'
  entity_id   TEXT NOT NULL,
  diff        TEXT CHECK (diff IS NULL OR json_valid(diff)),       -- {"field":[old,new]}
  created_at  TEXT NOT NULL
);
CREATE INDEX audit_log_entity ON audit_log(entity, entity_id, created_at);

-- ───────────────────────── Views ─────────────────────────
-- What the public site may show: published, live country. Postponed/cancelled stay visible until the original date passes.
CREATE VIEW v_public_listings AS
SELECT l.*, c.slug AS country_slug, c.name AS country_name, COALESCE(l.tz, c.tz) AS venue_tz, s.usually_text, s.usual_month,
       COALESCE(l.typical_month, s.usual_month) AS month_hint,
       CASE WHEN l.series_id IS NOT NULL THEN '/' || c.slug || '/' || l.series_id
            ELSE '/' || c.slug || '/' || l.id END AS path,
       CASE WHEN dp.id IS NOT NULL THEN 'dedicated' ELSE 'automatic' END AS page_kind,
       dp.id AS dedicated_page_id
FROM listings l
JOIN countries c ON c.id = l.country_id AND c.is_live = 1
LEFT JOIN series s ON s.id = l.series_id
LEFT JOIN dedicated_pages dp ON dp.status = 'published'
     AND (dp.series_id = l.series_id OR dp.listing_id = l.id)
WHERE l.status = 'published'
  AND (l.change_status = 'none' OR COALESCE(l.end_date, l.start_date, '9999-12-31') >= date('now'));

-- Cities and regions shown in search, "Popular:" and (later) city pages: derived from published listings.
-- Spelling must be consistent; the admin address form suggests existing values (see ADMIN.md).
CREATE VIEW v_places AS
SELECT 'city' AS kind, country_id, locality AS name, MAX(admin_area) AS inside,
       COUNT(*) AS listings,
       SUM(CASE WHEN COALESCE(end_date, start_date) >= date('now') OR start_date IS NULL THEN 1 ELSE 0 END) AS upcoming
FROM v_public_listings
WHERE location_scope <> 'country' AND locality <> ''
GROUP BY country_id, locality
UNION ALL
SELECT 'region', country_id, admin_area, NULL, COUNT(*),
       SUM(CASE WHEN COALESCE(end_date, start_date) >= date('now') OR start_date IS NULL THEN 1 ELSE 0 END)
FROM v_public_listings
WHERE location_scope <> 'country' AND admin_area <> '' AND admin_area <> locality
GROUP BY country_id, admin_area;

-- Re-check rule (ADMIN.md §4). Thresholds also live in `settings`; keep both in sync if you change them.
CREATE VIEW v_listing_freshness AS
WITH chk AS (
  SELECT listing_id,
         MAX(last_checked) AS last_any,
         MAX(CASE WHEN is_primary = 1 THEN last_checked END) AS last_primary
  FROM listing_sources GROUP BY listing_id
), base AS (
  SELECT l.id, l.status, l.date_status, l.start_date,
         COALESCE(l.typical_month, s.usual_month) AS month_hint,
         chk.last_any, chk.last_primary,
         CAST(julianday('now') - julianday(chk.last_any) AS INTEGER)     AS days_since_check,
         CAST(julianday('now') - julianday(chk.last_primary) AS INTEGER) AS days_since_primary,
         CAST(julianday(l.start_date) - julianday('now') AS INTEGER)     AS days_to_start
  FROM listings l
  LEFT JOIN series s ON s.id = l.series_id
  LEFT JOIN chk ON chk.listing_id = l.id
  WHERE l.status <> 'archived'
), hinted AS (
  SELECT *,
    CASE WHEN month_hint IS NULL THEN NULL ELSE
      CAST(julianday(
        CASE WHEN date(strftime('%Y','now') || '-' || printf('%02d', month_hint) || '-01') >= date('now','start of month')
             THEN date(strftime('%Y','now') || '-' || printf('%02d', month_hint) || '-01')
             ELSE date((CAST(strftime('%Y','now') AS INTEGER) + 1) || '-' || printf('%02d', month_hint) || '-01') END
      ) - julianday('now') AS INTEGER) END AS days_to_usual_month
  FROM base
)
SELECT id, status, last_any, days_since_check, days_to_start,
  CASE
    WHEN last_any IS NULL                                                     THEN 'Not checked yet'
    WHEN days_since_primary > 30 OR last_primary IS NULL                      THEN 'Source older than 30 days'
    WHEN days_to_start BETWEEN 0 AND 42 AND days_since_check > 7              THEN 'Starts in ' || days_to_start || ' days'
    WHEN date_status = 'expected' AND COALESCE(days_to_start, days_to_usual_month) <= 90 AND days_since_check > 14 THEN 'Expected dates — confirm'
    WHEN date_status = 'tba'      AND days_to_usual_month <= 90 AND days_since_check > 14 THEN 'Dates not announced'
  END AS recheck_reason
FROM hinted;
