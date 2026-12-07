import { chooseEdition, listingMonth, pickNearby, type NearbyResult } from '../listing-view';
import type { Category, EditionRow, ListingSource, ListingTime, PublicListing } from '../types';
import { listPublicListings } from './listings';

/** What an address resolves to: a listing to show, a redirect to its permanent address, or nothing (404). */
export type Resolved =
  { type: 'listing'; listing: PublicListing } | { type: 'redirect'; to: string } | null;

/**
 * Work out what `/{country}/{slug}` means.
 * - a series address shows the current or next edition (one permanent page per yearly festival);
 * - an edition's own id (`…-2027`) redirects to the series address;
 * - a one-off listing is found by its id.
 * Only published listings in live countries exist for this purpose, so everything else is a 404.
 */
export async function resolveListing(
  db: D1Database,
  countrySlug: string,
  slug: string,
  today: string,
): Promise<Resolved> {
  const bySeries = await listPublicListings(db, { country: countrySlug, series: slug });
  const edition = chooseEdition(bySeries, today);
  if (edition) return { type: 'listing', listing: edition };

  const [row] = (await listPublicListings(db, { country: countrySlug, id: slug })).filter(
    (l) => l.country_slug === countrySlug,
  );
  if (!row) return null;
  if (row.series_id) return { type: 'redirect', to: row.path };
  return { type: 'listing', listing: row };
}

export async function getTimes(db: D1Database, listingId: string): Promise<ListingTime[]> {
  const { results } = await db
    .prepare(
      'SELECT days, start_time, end_time, last_entry FROM listing_times WHERE listing_id = ? ORDER BY sort, id',
    )
    .bind(listingId)
    .all<ListingTime>();
  return results;
}

export async function getSources(db: D1Database, listingId: string): Promise<ListingSource[]> {
  const { results } = await db
    .prepare(
      'SELECT url, domain, note, last_checked, is_primary FROM listing_sources WHERE listing_id = ?',
    )
    .bind(listingId)
    .all<ListingSource>();
  return results;
}

export async function getCategory(db: D1Database, id: string | null): Promise<Category | null> {
  if (!id) return null;
  return db
    .prepare('SELECT id, label, bg, ink, svg FROM categories WHERE id = ?')
    .bind(id)
    .first<Category>();
}

/** Every published or finished edition of a series, for the "Every year" table. */
export async function getEditions(db: D1Database, seriesId: string): Promise<EditionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, edition_year, date_status, start_date, end_date, change_status
       FROM listings WHERE series_id = ? AND status IN ('published', 'archived') ORDER BY edition_year DESC`,
    )
    .bind(seriesId)
    .all<EditionRow>();
  return results;
}

/** "Also on in {region} in {month}" for a listing that hasn't finished; null hides the block. */
export async function getNearby(
  db: D1Database,
  listing: PublicListing,
  today: string,
  excludeIds: string[],
): Promise<NearbyResult | null> {
  const month = listingMonth(listing);
  if (!month) return null;
  const candidates = await listPublicListings(db, { country: listing.country_slug, month }, today);
  return pickNearby(listing, candidates, excludeIds);
}

/** All categories by id, so list rows can draw their badge without a query each. */
export async function getCategoryMap(db: D1Database): Promise<Map<string, Category>> {
  const { results } = await db
    .prepare('SELECT id, label, bg, ink, svg FROM categories')
    .all<Category>();
  return new Map(results.map((c) => [c.id, c]));
}
