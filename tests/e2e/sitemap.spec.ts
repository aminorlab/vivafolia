import { expect, test } from '@playwright/test';

// Local runs have PRELAUNCH off, so these show the real files.
test.describe('sitemap.xml and robots.txt', () => {
  test('robots.txt welcomes crawlers and points to the sitemap', async ({ request }) => {
    const res = await request.get('/robots.txt');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('Sitemap: https://vivafolia.com/sitemap.xml');
    expect(body).toContain('User-agent: OAI-SearchBot');
    expect(body).not.toMatch(/Disallow: \/\s*$/m);
  });

  test('sitemap.xml lists real pages only, each one existing', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/xml');
    const body = await res.text();
    const paths = [...body.matchAll(/<loc>https:\/\/vivafolia\.com([^<]*)<\/loc>/g)].map(
      (m) => m[1]!,
    );
    expect(paths).toContain('/singapore');
    expect(paths.some((p) => p.split('/').length === 3)).toBe(true);
    expect(paths.some((p) => p.includes('taiwan'))).toBe(false);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) {
      expect((await request.get(p, { maxRedirects: 0 })).status(), p).toBe(200);
    }
  });
});
