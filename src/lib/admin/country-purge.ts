// After a country changes (live or hidden, intro, photo, a merged city), clear the cached pages that show it:
// its page, the landing page and the sitemap. Listing pages follow within the 5-minute cache expiry.
import { env } from 'cloudflare:workers';
import { pingForCountry } from './indexnow';
import { purgeCache, urlsToPurge, type PurgeResult } from './purge';

export async function purgeCountry(
  db: D1Database,
  request: Request,
  id: string,
): Promise<PurgeResult> {
  const row = await db
    .prepare('SELECT slug FROM countries WHERE id = ?')
    .bind(id)
    .first<{ slug: string }>();
  if (!row) return 'skipped';
  const origin = new URL(request.url).origin;
  await pingForCountry(db, { key: env.INDEXNOW_KEY, prelaunch: env.PRELAUNCH }, origin, id);
  const files = urlsToPurge(origin, row.slug, '').map((u) =>
    u.endsWith('/') && u !== `${origin}/` ? u.slice(0, -1) : u,
  );
  return purgeCache({ token: env.CF_PURGE_TOKEN, zoneId: env.CF_ZONE_ID }, origin, [
    ...new Set(files),
  ]);
}
