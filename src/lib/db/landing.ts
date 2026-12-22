import { isOver } from '../country-view';
import {
  buildDestinations,
  categoryPhrase,
  rowOf,
  type RowSource,
  type RowTime,
  type CategoryOpt,
  type CountryOpt,
  type LandingRow,
  type PlaceOpt,
} from '../landing-view';
import { todayUtc } from '../months';
import { listLiveCountries } from './countries';
import { listPlaces, listPublicListings } from './listings';

export interface LandingData {
  rows: LandingRow[];
  categories: CategoryOpt[];
  countries: CountryOpt[];
  places: PlaceOpt[];
}

/**
 * Everything the landing page needs, in one go: every listing still to come (slimmed), the categories in
 * picker order, the live countries with counts, and the cities and regions. Hundreds of listings stay small
 * enough to send whole, which keeps every pick instant and needs no request per pick.
 */
export async function loadLanding(db: D1Database, now: Date = new Date()): Promise<LandingData> {
  const [listings, cats, liveCountries, placeRows, sources, times] = await Promise.all([
    listPublicListings(db, {}, todayUtc(now)),
    db
      .prepare('SELECT id, label, bg, ink, svg FROM categories ORDER BY sort, label')
      .all<{ id: string; label: string; bg: string; ink: string; svg: string }>(),
    listLiveCountries(db),
    listPlaces(db),
    db
      .prepare(
        `SELECT listing_id, domain, last_checked FROM listing_sources
         WHERE is_primary = 1 AND listing_id IN (SELECT id FROM v_public_listings)`,
      )
      .all<RowSource & { listing_id: string }>(),
    db
      .prepare(
        `SELECT listing_id, start_time, end_time FROM listing_times
         WHERE listing_id IN (SELECT id FROM v_public_listings) ORDER BY listing_id, sort, id`,
      )
      .all<RowTime & { listing_id: string }>(),
  ]);
  const sourceOf = new Map(sources.results.map((r) => [r.listing_id, r]));
  // A listing with one time shows it in its row; the first time is all a row ever needs.
  const timeOf = new Map<string, RowTime>();
  for (const t of times.results) if (!timeOf.has(t.listing_id)) timeOf.set(t.listing_id, t);
  const rows = listings
    .filter((l) => !isOver(l, now))
    .map((l) => rowOf(l, sourceOf.get(l.id), timeOf.get(l.id), now));

  const { countries, places } = buildDestinations(rows, liveCountries, placeRows);

  return {
    rows,
    categories: cats.results.map((c) => ({
      id: c.id,
      label: c.label,
      phrase: categoryPhrase(c.id, c.label),
      bg: c.bg,
      ink: c.ink,
      svg: c.svg,
    })),
    countries,
    places,
  };
}
