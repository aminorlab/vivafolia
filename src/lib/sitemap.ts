// sitemap.xml and robots.txt text. Plain functions, so they are easy to test.
import { canonicalUrl } from './seo';

export interface SitemapEntry {
  path: string; // '/japan' or '/japan/sapporo-snow-festival'
  lastmod: string | null; // a date or timestamp; only the day is written
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The newest of several dates or timestamps (they sort as text), as 'YYYY-MM-DD'; null if none. */
export function newestDay(values: (string | null | undefined)[]): string | null {
  const days = values.filter((v): v is string => !!v).map((v) => v.slice(0, 10));
  return days.length ? days.reduce((a, b) => (a > b ? a : b)) : null;
}

export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries
    .map((e) => {
      const lastmod = e.lastmod ? `<lastmod>${e.lastmod.slice(0, 10)}</lastmod>` : '';
      return `  <url><loc>${escapeXml(canonicalUrl(e.path))}</loc>${lastmod}</url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

// Search and AI search crawlers are welcome: they are how travellers find us.
const WELCOMED = [
  'Googlebot',
  'Bingbot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
];
const KEEP_OUT = ['Disallow: /admin', 'Disallow: /api/admin'];

/** Before launch: keep every crawler out. */
export const ROBOTS_PRELAUNCH = 'User-agent: *\nDisallow: /\n';

export function robotsTxt(): string {
  const groups = [...WELCOMED, '*'].map((ua) => `User-agent: ${ua}`);
  return `${groups.join('\n')}\nAllow: /\n${KEEP_OUT.join('\n')}\n\nSitemap: ${canonicalUrl('/sitemap.xml')}\n`;
}
