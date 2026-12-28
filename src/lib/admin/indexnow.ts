// IndexNow (indexnow.org): tells Bing, Yandex, Naver and other search engines straight away that a page was added,
// changed or removed, instead of waiting for them to come back. Like the cache purge it is a courtesy: it never
// makes a save fail, and it only acts on the live site, after launch, when a key is set.
//
// The key is public by design: it is also served as text at /indexnow.txt so the search engines can check we own
// the site. It is not a password, so it lives in wrangler.toml.
import { canonicalUrl } from '../seo';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/IndexNow';
const HOST = 'vivafolia.com';

export interface IndexNowConfig {
  key?: string;
  /** "true" before launch: nothing is pinged, because nothing is public yet. */
  prelaunch?: string;
}

/** 'sent' = accepted; 'skipped' = not set up, before launch or not the live site; 'failed' = tried and it didn't work. */
export type PingResult = 'sent' | 'skipped' | 'failed';

/** Only the real site is announced. Staging and local addresses never are. */
export function isLiveSite(origin: string): boolean {
  const host = new URL(origin).hostname;
  return host === HOST || host === `www.${HOST}`;
}

export async function pingIndexNow(
  config: IndexNowConfig,
  origin: string,
  paths: string[],
  doFetch: typeof fetch = fetch,
): Promise<PingResult> {
  if (!config.key || config.prelaunch === 'true' || !isLiveSite(origin) || paths.length === 0) {
    return 'skipped';
  }
  try {
    const res = await doFetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: HOST,
        key: config.key,
        keyLocation: canonicalUrl('/indexnow.txt'),
        urlList: [...new Set(paths)].map((p) => canonicalUrl(p)),
      }),
      signal: AbortSignal.timeout(4000),
    });
    // 200 and 202 both mean it was received (202: the key is still being checked).
    return res.status === 200 || res.status === 202 ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

/** The pages that show one listing: its own page and its country page. Drafts aren't public, so they aren't sent. */
export async function pingForListing(
  db: D1Database,
  config: IndexNowConfig,
  origin: string,
  id: string,
  doFetch: typeof fetch = fetch,
): Promise<PingResult> {
  if (!config.key || config.prelaunch === 'true' || !isLiveSite(origin)) return 'skipped';
  const row = await db
    .prepare(
      `SELECT l.status, l.series_id, c.slug FROM listings l JOIN countries c ON c.id = l.country_id WHERE l.id = ?`,
    )
    .bind(id)
    .first<{ status: string; series_id: string | null; slug: string }>();
  if (!row || row.status === 'draft') return 'skipped';
  return pingIndexNow(
    config,
    origin,
    [`/${row.slug}/${row.series_id ?? id}`, `/${row.slug}`],
    doFetch,
  );
}

/** A country page changed (live or hidden, intro, photo): its page and the landing page. */
export async function pingForCountry(
  db: D1Database,
  config: IndexNowConfig,
  origin: string,
  id: string,
  doFetch: typeof fetch = fetch,
): Promise<PingResult> {
  if (!config.key || config.prelaunch === 'true' || !isLiveSite(origin)) return 'skipped';
  const row = await db
    .prepare('SELECT slug FROM countries WHERE id = ?')
    .bind(id)
    .first<{ slug: string }>();
  if (!row) return 'skipped';
  return pingIndexNow(config, origin, [`/${row.slug}`, '/'], doFetch);
}
