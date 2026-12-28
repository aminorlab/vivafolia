-- Re-check rules now come from Settings. The view reads the numbers from `settings` and falls back to the original
-- ones (30 days; 42 days / 7; 90 days / 14) when a row isn't there, so a database with no settings behaves as before.

DROP VIEW IF EXISTS v_listing_freshness;

CREATE VIEW v_listing_freshness AS
WITH cfg AS (
  SELECT
    COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'recheck_source_days'), 30)     AS source_days,
    COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'recheck_soon_days'), 42)       AS soon_days,
    COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'recheck_soon_every'), 7)       AS soon_every,
    COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'recheck_uncertain_days'), 90)  AS uncertain_days,
    COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'recheck_uncertain_every'), 14) AS uncertain_every
), chk AS (
  SELECT listing_id,
         MAX(last_checked) AS last_any,
         MAX(CASE WHEN is_primary = 1 THEN last_checked END) AS last_primary
  FROM listing_sources GROUP BY listing_id
), base AS (
  SELECT l.id, l.status, l.date_status, l.start_date,
         COALESCE(l.typical_month, s.usual_month) AS month_hint,
         chk.last_any, chk.last_primary,
         CAST(julianday(date('now')) - julianday(chk.last_any) AS INTEGER)     AS days_since_check,
         CAST(julianday(date('now')) - julianday(chk.last_primary) AS INTEGER) AS days_since_primary,
         CAST(julianday(l.start_date) - julianday(date('now')) AS INTEGER)     AS days_to_start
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
      ) - julianday(date('now')) AS INTEGER) END AS days_to_usual_month
  FROM base
)
SELECT id, status, last_any, days_since_check, days_to_start,
  CASE
    WHEN last_any IS NULL                                                     THEN 'Not checked yet'
    WHEN days_since_primary > (SELECT source_days FROM cfg) OR last_primary IS NULL
                                                                              THEN 'Source older than ' || (SELECT source_days FROM cfg) || ' days'
    WHEN days_to_start BETWEEN 0 AND (SELECT soon_days FROM cfg) AND days_since_check > (SELECT soon_every FROM cfg)
                                                                              THEN 'Starts in ' || days_to_start || ' days'
    WHEN date_status = 'expected' AND COALESCE(days_to_start, days_to_usual_month) <= (SELECT uncertain_days FROM cfg)
         AND days_since_check > (SELECT uncertain_every FROM cfg)             THEN 'Expected dates — confirm'
    WHEN date_status = 'tba' AND days_to_usual_month <= (SELECT uncertain_days FROM cfg)
         AND days_since_check > (SELECT uncertain_every FROM cfg)             THEN 'Dates not announced'
  END AS recheck_reason
FROM hinted;
