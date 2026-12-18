-- Removes every sample listing (id starting 'sample-') together with the rows that hang off it, in the order the
-- database needs. Real listings are never touched. Run it with scripts/clear-samples.mjs, which refuses production.
--   Gone with the listing: its sources and times (the database cascades), any dedicated page, report links, and
--   inbox messages about it (with their replies).
--   Kept: the audit log (it is a record of what was done, including to samples), and countries and categories
--   (shared by every listing). Cities are not stored on their own, so they disappear when their last listing does.

DELETE FROM submission_replies WHERE submission_id IN (
  SELECT id FROM submissions WHERE listing_id LIKE 'sample-%' OR draft_listing_id LIKE 'sample-%');
DELETE FROM submissions WHERE listing_id LIKE 'sample-%' OR draft_listing_id LIKE 'sample-%';
DELETE FROM report_links WHERE listing_id LIKE 'sample-%';
DELETE FROM dedicated_pages WHERE listing_id LIKE 'sample-%' OR series_id LIKE 'sample-%';

-- A real event that sits under a sample festival is kept and simply stops being "during" it.
UPDATE listings SET festival_id = NULL WHERE festival_id LIKE 'sample-%' AND id NOT LIKE 'sample-%';
-- Events during a sample festival first, then everything else.
DELETE FROM listings WHERE id LIKE 'sample-%' AND festival_id IS NOT NULL;
DELETE FROM listings WHERE id LIKE 'sample-%';
DELETE FROM series WHERE id LIKE 'sample-%' AND NOT EXISTS (SELECT 1 FROM listings WHERE series_id = series.id);
