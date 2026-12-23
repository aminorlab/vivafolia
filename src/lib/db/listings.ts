import { nextMonthRange, todayUtc } from '../months';
import type { PlaceRow, PublicListing } from '../types';

/**
 * The columns the public site and API may show. A whitelist on purpose: `v_public_listings` is
 * built on `listings.*`, which also holds private fields (claimed_by_email, image_source_note, import_id).
 */
const PUBLIC_COLUMNS = `
  id, series_id, edition_year, kind, name, type_label, category_id, festival_id, one_line,
  country_id, country_slug, country_name, path, page_kind,
  location_scope, venue_name, street, street2, locality, admin_area, postal_code,
  latitude, longitude, map_url, venue_tz,
  date_status, start_date, end_date, month_hint, usually_text, times_mode, recurrence,
  change_status, rescheduled_from, when_override,
  cost_text, is_free, official_url, organiser_name, claimed_at IS NOT NULL AS claimed,
  image_key, image_w, image_h, image_alt, image_credit, image_focus_x, image_focus_y, updated_at`;

export interface ListingFilters {
  country?: string; // slug ('singapore') or id ('sg')
  place?: string; // a city or region name, as listed by /api/places
  month?: number; // 1 to 12: the next time that month comes round
  category?: string;
  kind?: 'festival' | 'event';
  festival?: string; // a festival edition id: its events
  series?: string; // a series id: all its editions
  id?: string; // one listing id
}

/**
 * Published listings in live countries, soonest first (dates not announced go last).
 * `today` is a parameter so tests don't depend on the clock.
 */
export async function listPublicListings(
  db: D1Database,
  filters: ListingFilters = {},
  today: string = todayUtc(),
): Promise<PublicListing[]> {
  const where: string[] = [];
  const args: (string | number)[] = [];

  if (filters.country) {
    where.push('(country_id = ? OR country_slug = ?)');
    args.push(filters.country, filters.country);
  }
  if (filters.place) {
    // A city or region, plus the country-wide festivals of whichever country has that place.
    where.push(`(locality = ? COLLATE NOCASE OR admin_area = ? COLLATE NOCASE
      OR (location_scope = 'country' AND country_id IN
          (SELECT country_id FROM v_places WHERE name = ? COLLATE NOCASE)))`);
    args.push(filters.place, filters.place, filters.place);
  }
  if (filters.month) {
    // Overlap test, so a 17 Nov to 3 Jan light-up shows in Nov, Dec and Jan.
    // Listings without dates match on their usual month instead.
    const { from, to } = nextMonthRange(filters.month, today);
    where.push(`((start_date IS NOT NULL AND start_date <= ? AND COALESCE(end_date, start_date) >= ?)
      OR (start_date IS NULL AND month_hint = ?))`);
    args.push(to, from, filters.month);
  }
  if (filters.category) {
    where.push('category_id = ?');
    args.push(filters.category);
  }
  if (filters.kind) {
    where.push('kind = ?');
    args.push(filters.kind);
  }
  if (filters.series) {
    where.push('series_id = ?');
    args.push(filters.series);
  }
  if (filters.id) {
    where.push('id = ?');
    args.push(filters.id);
  }
  if (filters.festival) {
    where.push('festival_id = ?');
    args.push(filters.festival);
  }

  const sql = `SELECT ${PUBLIC_COLUMNS} FROM v_public_listings
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY start_date IS NULL, start_date, name`;
  const { results } = await db
    .prepare(sql)
    .bind(...args)
    .all<PublicListing>();
  return results;
}

/**
 * Cities and regions that have something coming up, busiest first (for search and "Popular:").
 * Only live countries appear, because `v_places` reads `v_public_listings`.
 */
export async function listPlaces(db: D1Database, country?: string): Promise<PlaceRow[]> {
  const sql = `SELECT p.kind, p.country_id, c.slug AS country_slug, p.name, p.inside, p.listings, p.upcoming
    FROM v_places p JOIN countries c ON c.id = p.country_id
    WHERE p.upcoming > 0 ${country ? 'AND (p.country_id = ? OR c.slug = ?)' : ''}
    ORDER BY p.upcoming DESC, p.name`;
  const stmt = db.prepare(sql);
  const { results } = await (country ? stmt.bind(country, country) : stmt).all<PlaceRow>();
  return results;
}
