import { isOver } from '../country-view';
import {
  categoryPhrase,
  rowOf,
  type RowSource,
  slugify,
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
  const [listings, cats, liveCountries, placeRows, sources] = await Promise.all([
    listPublicListings(db, {}, todayUtc(now)),
    db
      .prepare('SELECT id, label, bg, svg FROM categories ORDER BY sort, label')
      .all<{ id: string; label: string; bg: string; svg: string }>(),
    listLiveCountries(db),
    listPlaces(db),
    db
      .prepare(
        `SELECT listing_id, domain, last_checked FROM listing_sources
         WHERE is_primary = 1 AND listing_id IN (SELECT id FROM v_public_listings)`,
      )
      .all<RowSource & { listing_id: string }>(),
  ]);
  const sourceOf = new Map(sources.results.map((r) => [r.listing_id, r]));
  const rows = listings.filter((l) => !isOver(l, now)).map((l) => rowOf(l, sourceOf.get(l.id)));

  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.countrySlug, (counts.get(r.countrySlug) ?? 0) + 1);

  const countryName = new Map(liveCountries.map((c) => [c.slug, c.name]));
  const seen = new Set<string>();
  const places: PlaceOpt[] = [];
  for (const p of placeRows) {
    const slug = slugify(p.name);
    if (!slug || seen.has(slug)) continue; // same name in two countries: the busier one wins
    seen.add(slug);
    places.push({
      kind: p.kind,
      slug,
      name: p.name,
      countrySlug: p.country_slug,
      countryName: countryName.get(p.country_slug) ?? '',
      upcoming: p.upcoming,
    });
  }

  return {
    rows,
    categories: cats.results.map((c) => ({
      id: c.id,
      label: c.label,
      phrase: categoryPhrase(c.id, c.label),
      bg: c.bg,
      svg: c.svg,
    })),
    countries: liveCountries.map((c) => ({
      slug: c.slug,
      name: c.name,
      region: c.region,
      count: counts.get(c.slug) ?? 0,
    })),
    places,
  };
}
