import { SITE } from '../../config/site';
import { newestDay, type SitemapEntry } from '../sitemap';

interface Row {
  country_slug: string;
  path: string;
  updated_at: string;
  last_checked: string | null;
}

/**
 * Every page that exists: the home page, List your event, About, Privacy and Terms, each live Country page and each listing page (one per permanent
 * address, so a yearly festival appears once). lastmod = the newest of the listing's `updated_at` and its
 * primary source's `last_checked`. Coming soon and hidden countries never appear (the view only has live ones).
 */
export async function getSitemapEntries(db: D1Database): Promise<SitemapEntry[]> {
  const { results: countries } = await db
    .prepare('SELECT slug FROM countries WHERE is_live = 1 ORDER BY sort, slug')
    .all<{ slug: string }>();
  const { results: rows } = await db
    .prepare(
      `SELECT v.country_slug, v.path, v.updated_at, ls.last_checked
       FROM v_public_listings v
       LEFT JOIN listing_sources ls ON ls.listing_id = v.id AND ls.is_primary = 1
       ORDER BY v.path`,
    )
    .all<Row>();

  const byPath = new Map<string, string[]>();
  const byCountry = new Map<string, string[]>();
  for (const r of rows) {
    byPath.set(r.path, [...(byPath.get(r.path) ?? []), r.updated_at, r.last_checked ?? '']);
    byCountry.set(r.country_slug, [
      ...(byCountry.get(r.country_slug) ?? []),
      r.updated_at,
      r.last_checked ?? '',
    ]);
  }
  // The home page lists everything, so it changes whenever any listing does.
  const everything = [...byPath.values()].flat();
  return [
    { path: '/', lastmod: newestDay(everything) },
    { path: '/list-your-event', lastmod: SITE.pagesUpdated },
    { path: '/about', lastmod: SITE.pagesUpdated },
    { path: '/privacy', lastmod: SITE.legalUpdated },
    { path: '/terms', lastmod: SITE.legalUpdated },
    ...countries.map((c) => ({
      path: `/${c.slug}`,
      lastmod: newestDay(byCountry.get(c.slug) ?? []),
    })),
    ...[...byPath].map(([path, dates]) => ({ path, lastmod: newestDay(dates) })),
  ];
}
