import { isOver } from '../country-view';
import type { Country, PublicListing } from '../types';
import { listLiveCountries } from './countries';
import { listPublicListings } from './listings';

export interface PrimarySource {
  domain: string;
  last_checked: string | null;
}

/** Each listing's primary source in one query, for "From {domain} · checked {date}" on list rows. */
export async function getPrimarySources(
  db: D1Database,
  countryId: string,
): Promise<Map<string, PrimarySource>> {
  const { results } = await db
    .prepare(
      `SELECT listing_id, domain, last_checked FROM listing_sources
       WHERE is_primary = 1 AND listing_id IN (SELECT id FROM v_public_listings WHERE country_id = ?)`,
    )
    .bind(countryId)
    .all<PrimarySource & { listing_id: string }>();
  return new Map(
    results.map((r) => [r.listing_id, { domain: r.domain, last_checked: r.last_checked }]),
  );
}

export interface CountryTile {
  country: Country;
  festivals: number;
  events: number;
  next: PublicListing | null;
}

/** The other live countries with their counts and what starts next, for "More places on Vivafolia". */
export async function getCountryTiles(
  db: D1Database,
  exceptId: string,
  now: Date = new Date(),
): Promise<CountryTile[]> {
  const [countries, listings] = await Promise.all([listLiveCountries(db), listPublicListings(db)]);
  const live = listings.filter((l) => !isOver(l, now));
  return countries
    .filter((c) => c.id !== exceptId)
    .map((country) => {
      const own = live.filter((l) => l.country_id === country.id);
      return {
        country,
        festivals: own.filter((l) => l.kind === 'festival').length,
        events: own.filter((l) => l.kind === 'event').length,
        next: own.find((l) => l.start_date !== null) ?? null, // already sorted soonest first
      };
    });
}
