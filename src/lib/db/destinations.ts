import { isOver } from '../country-view';
import { buildDestinations, type CountryOpt, type PlaceOpt } from '../landing-view';
import { todayUtc } from '../months';
import { listLiveCountries } from './countries';
import { listPlaces, listPublicListings } from './listings';

/** The live countries (with counts) and the places, for the header's destination picker on every page. */
export async function loadDestinations(
  db: D1Database,
  now: Date = new Date(),
): Promise<{ countries: CountryOpt[]; places: PlaceOpt[] }> {
  const [listings, countries, places] = await Promise.all([
    listPublicListings(db, {}, todayUtc(now)),
    listLiveCountries(db),
    listPlaces(db),
  ]);
  const rows = listings
    .filter((l) => !isOver(l, now))
    .map((l) => ({ countrySlug: l.country_slug }));
  return buildDestinations(rows, countries, places);
}
