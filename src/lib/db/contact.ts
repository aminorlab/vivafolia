// What the /contact forms read: one listing for the "About this listing" strip, and a name search for the pick-a-listing
// box. Only published listings in live countries (v_public_listings), the same ones a visitor can see.
import { toStrip, type ListingStrip } from '../contact/strip';

const COLUMNS = `id, name, date_status, start_date, end_date, location_scope, locality, admin_area,
  country_name, path, official_url`;

export async function getListingStrip(db: D1Database, id: string): Promise<ListingStrip | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM v_public_listings WHERE id = ?`)
    .bind(id)
    .first();
  return row ? toStrip(row as never) : null;
}

/** Listings whose name or city contains `q`, soonest first (dates not announced last). At most 8. */
export async function searchListings(db: D1Database, q: string): Promise<ListingStrip[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  // `!` is the escape character, so a typed % or _ is just a letter.
  const like = `%${term.replace(/[!%_]/g, '!$&')}%`;
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM v_public_listings
       WHERE name LIKE ?1 ESCAPE '!' OR locality LIKE ?1 ESCAPE '!'
       ORDER BY (start_date IS NULL), COALESCE(end_date, start_date) < date('now'), start_date, name
       LIMIT 8`,
    )
    .bind(like)
    .all();
  return results.map((r) => toStrip(r as never));
}
