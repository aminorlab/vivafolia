import type { Country } from '../types';

/** Live countries only (hidden ones never show on the public site), in picker order. */
export async function listLiveCountries(db: D1Database): Promise<Country[]> {
  const { results } = await db
    .prepare(
      'SELECT id, slug, name, region, tz, intro, image_key, image_credit, image_alt FROM countries WHERE is_live = 1 ORDER BY sort, name',
    )
    .all<Country>();
  return results;
}
