import type { Country } from '../types';

/** Live countries only (hidden ones never show on the public site), in picker order. */
export async function listLiveCountries(db: D1Database): Promise<Country[]> {
  const { results } = await db
    .prepare(
      'SELECT id, slug, name, region, tz, intro, image_key, image_credit, image_alt, image_focus_x, image_focus_y FROM countries WHERE is_live = 1 ORDER BY sort, name',
    )
    .all<Country>();
  return results;
}

/** One live country by its page address ('singapore'), or null: hidden countries have no public pages. */
export async function getLiveCountryBySlug(db: D1Database, slug: string): Promise<Country | null> {
  return db
    .prepare(
      'SELECT id, slug, name, region, tz, intro, image_key, image_credit, image_alt, image_focus_x, image_focus_y FROM countries WHERE slug = ? AND is_live = 1',
    )
    .bind(slug)
    .first<Country>();
}

/**
 * A hidden country that has `coming_soon` on (e.g. Taiwan while it is being filled in): its address shows the
 * Coming soon page instead of a 404. A live country, or a hidden one without the flag, returns null.
 */
export async function getComingSoonCountryBySlug(
  db: D1Database,
  slug: string,
): Promise<Country | null> {
  return db
    .prepare(
      'SELECT id, slug, name, region, tz, intro, image_key, image_credit, image_alt, image_focus_x, image_focus_y FROM countries WHERE slug = ? AND is_live = 0 AND coming_soon = 1',
    )
    .bind(slug)
    .first<Country>();
}
