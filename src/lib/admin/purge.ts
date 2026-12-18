// After a listing goes live, changes or comes off the site, the pages that show it are purged from Cloudflare's
// cache by URL, so the change is visible straight away instead of after the 5-minute expiry.
// Purging is a courtesy, never a requirement: with no token set, off our own zone, or on any error, the save still
// succeeds and the 5-minute expiry does the job.

export interface PurgeConfig {
  /** A Cloudflare API token that may only purge cache for the zone (Zone > Cache Purge). */
  token?: string;
  zoneId?: string;
}

/** 'purged' = asked and accepted; 'skipped' = not set up or not our domain; 'failed' = tried and it didn't work. */
export type PurgeResult = 'purged' | 'skipped' | 'failed';

const ZONE_DOMAIN = 'vivafolia.com';

/** The addresses that show a listing: its page, its country page, the landing page and the sitemap. */
export function urlsToPurge(origin: string, countrySlug: string, pathId: string): string[] {
  const host = new URL(origin).hostname;
  const origins = new Set([origin]);
  // Production answers on both vivafolia.com and www.
  if (host === ZONE_DOMAIN) origins.add(`https://www.${ZONE_DOMAIN}`);
  if (host === `www.${ZONE_DOMAIN}`) origins.add(`https://${ZONE_DOMAIN}`);
  const paths = ['/', `/${countrySlug}`, `/${countrySlug}/${pathId}`, '/sitemap.xml'];
  return [...origins].flatMap((o) => paths.map((p) => o + p));
}

export function inOurZone(origin: string): boolean {
  const host = new URL(origin).hostname;
  return host === ZONE_DOMAIN || host.endsWith(`.${ZONE_DOMAIN}`);
}

export async function purgeCache(
  config: PurgeConfig,
  origin: string,
  files: string[],
  doFetch: typeof fetch = fetch,
): Promise<PurgeResult> {
  if (!config.token || !config.zoneId || !inOurZone(origin) || files.length === 0) return 'skipped';
  try {
    const res = await doFetch(
      `https://api.cloudflare.com/client/v4/zones/${config.zoneId}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files }),
        signal: AbortSignal.timeout(4000),
      },
    );
    return res.ok ? 'purged' : 'failed';
  } catch {
    return 'failed';
  }
}

/**
 * Purges the pages for one listing, but only when the listing is (or just stopped being) public: a draft is
 * not on the site, so there is nothing to purge.
 */
export async function purgeForListing(
  db: D1Database,
  config: PurgeConfig,
  origin: string,
  id: string,
  doFetch: typeof fetch = fetch,
): Promise<PurgeResult> {
  const row = await db
    .prepare(
      `SELECT l.status, l.series_id, c.slug FROM listings l JOIN countries c ON c.id = l.country_id WHERE l.id = ?`,
    )
    .bind(id)
    .first<{ status: string; series_id: string | null; slug: string }>();
  if (!row || row.status === 'draft') return 'skipped';
  return purgeCache(config, origin, urlsToPurge(origin, row.slug, row.series_id ?? id), doFetch);
}
