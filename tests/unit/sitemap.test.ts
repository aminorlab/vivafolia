import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { getSitemapEntries } from '../../src/lib/db/sitemap';
import { newestDay, robotsTxt, ROBOTS_PRELAUNCH, sitemapXml } from '../../src/lib/sitemap';
import { addListing, makeLive, resetData } from './fixtures';

describe('newestDay', () => {
  it('picks the newest day from dates and timestamps', () => {
    expect(newestDay(['2026-12-01T10:00:00Z', '2026-12-05', '', null])).toBe('2026-12-05');
    expect(newestDay([null, ''])).toBeNull();
  });
});

describe('sitemapXml', () => {
  it('writes full canonical addresses with a lastmod day, and escapes text', () => {
    const xml = sitemapXml([
      { path: '/japan/a&b', lastmod: '2026-12-05T01:00:00Z' },
      { path: '/', lastmod: null },
    ]);
    expect(xml).toContain(
      '<loc>https://vivafolia.com/japan/a&amp;b</loc><lastmod>2026-12-05</lastmod>',
    );
    expect(xml).toContain('<url><loc>https://vivafolia.com/</loc></url>');
  });
});

describe('robots', () => {
  it('before launch keeps everyone out and names no sitemap', () => {
    expect(ROBOTS_PRELAUNCH).toContain('Disallow: /\n');
    expect(ROBOTS_PRELAUNCH).not.toContain('Sitemap');
  });

  it('after launch welcomes search and AI search crawlers, hides admin and points to the sitemap', () => {
    const t = robotsTxt();
    for (const bot of [
      'Googlebot',
      'Bingbot',
      'OAI-SearchBot',
      'Claude-SearchBot',
      'PerplexityBot',
    ]) {
      expect(t).toContain(`User-agent: ${bot}`);
    }
    expect(t).toContain('Allow: /');
    expect(t).toContain('Disallow: /admin');
    expect(t).not.toMatch(/Disallow: \/\n/);
    expect(t).toContain('Sitemap: https://vivafolia.com/sitemap.xml');
  });
});

describe('getSitemapEntries', () => {
  beforeEach(async () => {
    await resetData();
    await makeLive('sg', 'jp');
    await env.DB.prepare("UPDATE countries SET coming_soon = 1 WHERE id = 'tw'").run();
    await env.DB.prepare(
      "INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES ('snow', 'jp', 'announced', NULL, 'Usually early February', 2, '2026-01-01T00:00:00Z')",
    ).run();
  });

  it('lists the home page, live Country pages and one address per listing', async () => {
    await addListing({
      id: 'snow-2026',
      series_id: 'snow',
      edition_year: 2026,
      country_id: 'jp',
      start_date: '2026-02-05',
    });
    await addListing({
      id: 'snow-2027',
      series_id: 'snow',
      edition_year: 2027,
      country_id: 'jp',
      start_date: '2027-02-05',
    });
    await addListing({ id: 'one-off' });
    const paths = (await getSitemapEntries(env.DB)).map((e) => e.path);
    expect(paths).toContain('/');
    expect(paths).toEqual(
      expect.arrayContaining(['/list-your-event', '/about', '/privacy', '/terms']),
    );
    expect(paths).toContain('/singapore');
    expect(paths).toContain('/japan');
    expect(paths.filter((p) => p === '/japan/snow')).toHaveLength(1);
    expect(paths).toContain('/singapore/one-off');
    expect(paths.some((p) => p.includes('snow-2027'))).toBe(false);
    expect(paths.some((p) => p.includes('taiwan'))).toBe(false);
  });

  it('leaves out drafts and listings in hidden countries', async () => {
    await addListing({ id: 'draft', status: 'draft' });
    await addListing({ id: 'tw-one', country_id: 'tw', locality: 'Taipei', venue_name: 'Park' });
    const paths = (await getSitemapEntries(env.DB)).map((e) => e.path);
    expect(paths.some((p) => p.endsWith('/draft') || p.endsWith('/tw-one'))).toBe(false);
  });

  it('lastmod is the newest of updated_at and the primary source check', async () => {
    await addListing({ id: 'one-off', updated_at: '2026-12-01T00:00:00Z' });
    await env.DB.prepare(
      "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('one-off','https://a.example','a.example','2026-12-05',1)",
    ).run();
    const e = (await getSitemapEntries(env.DB)).find((x) => x.path === '/singapore/one-off');
    expect(e?.lastmod).toBe('2026-12-05');
  });
});
