import { expect, test, type Page } from '@playwright/test';

// The visit counter in the browser (METRICS.md section 5). Events are caught on their way to /api/e, so
// these checks don't depend on anything being written; the Worker's side is in tests/unit/stats.test.ts.
interface Sent {
  t: string;
  listing_id?: string;
  value?: string;
  p?: string;
  src?: { g: string; s: string; c: string; l: string };
}

async function listen(page: Page): Promise<Sent[]> {
  const sent: Sent[] = [];
  await page.route('**/api/e', async (route) => {
    sent.push(JSON.parse(route.request().postData() ?? '{}') as Sent);
    await route.fulfill({ status: 204 });
  });
  return sent;
}
const of = (sent: Sent[], t: string) => sent.filter((e) => e.t === t);
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('astro-island')?.hasAttribute('ssr') === false);

test.describe('visit counter', () => {
  test('a listing page sends one visit, one visitor and one page view for that listing', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/japan/sapporo-snow-festival');
    await expect.poll(() => sent.length).toBeGreaterThanOrEqual(3);
    expect(of(sent, 'visit')).toHaveLength(1);
    expect(of(sent, 'visitor')).toHaveLength(1);
    const views = of(sent, 'pageview');
    expect(views).toHaveLength(1);
    expect(views[0]?.listing_id).toMatch(/^sapporo-snow-festival/);
    expect(views[0]?.p).toBe('/japan/sapporo-snow-festival');
    expect(views[0]?.src?.g).toBe('unknown'); // no referrer, no tags
    expect(JSON.stringify(sent)).not.toMatch(/ip|agent/i);
  });

  test('a reload, or going back and forth, adds no page view, visit or visitor', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/japan/sapporo-snow-festival');
    await expect.poll(() => of(sent, 'pageview').length).toBe(1);
    await page.reload();
    await page.goto('/singapore');
    await page.goBack();
    await page.waitForLoadState('networkidle');
    expect(of(sent, 'visit')).toHaveLength(1);
    expect(of(sent, 'visitor')).toHaveLength(1);
    expect(of(sent, 'pageview').filter((e) => e.listing_id)).toHaveLength(1);
  });

  test('the first page works out where the visit came from, and later events carry it', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/singapore?utm_source=instagram-bio&utm_campaign=dec');
    await expect.poll(() => of(sent, 'pageview').length).toBe(1);
    expect(of(sent, 'visit')[0]?.src).toEqual({
      g: 'own',
      s: 'instagram-bio',
      c: 'dec',
      l: '/singapore',
    });
    await page.goto('/japan');
    await expect.poll(() => of(sent, 'pageview').length).toBe(2);
    expect(of(sent, 'visit')).toHaveLength(1); // a second page is the same visit
    expect(of(sent, 'pageview')[1]?.src?.s).toBe('instagram-bio');
  });

  test('"Official site" sends one click before the link is followed, and never twice', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/japan/sapporo-snow-festival');
    await expect.poll(() => of(sent, 'pageview').length).toBe(1);
    // Stop the link leaving the site; the click is counted when it is pressed, not when it lands.
    await page.evaluate(() =>
      document.addEventListener('click', (e) => e.preventDefault(), { once: false }),
    );
    const link = page.getByRole('link', { name: 'Official site ↗' });
    await link.click();
    await link.click();
    await expect.poll(() => of(sent, 'click').length).toBe(1);
    expect(of(sent, 'click')[0]?.listing_id).toMatch(/^sapporo-snow-festival/);
    await expect(link).toHaveAttribute('href', /^https:\/\/(?!vivafolia)/); // never wrapped or redirected
  });

  test('a row seen for a whole second is one impression; one scrolled past is none', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/singapore');
    await expect.poll(() => of(sent, 'pageview').length).toBe(1);
    const cards = page.locator('[data-impression]:visible');
    expect(await cards.count()).toBeGreaterThan(1);
    const first = cards.first();
    await first.scrollIntoViewIfNeeded();
    expect(of(sent, 'impression')).toHaveLength(0); // not yet: it needs a full second
    await expect.poll(() => of(sent, 'impression').length, { timeout: 4000 }).toBeGreaterThan(0);
    const id = await first.getAttribute('data-impression');
    const all = of(sent, 'impression').map((e) => e.listing_id);
    expect(all).toContain(id);
    expect(new Set(all).size).toBe(all.length); // each listing once per visit
  });

  test('on the landing page the finder sends tab, category, month and place events', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/');
    await ready(page);
    const word = (w: string) => page.locator(`[data-word="${w}"]`);

    await word('what').click();
    await page
      .locator('#panel-what')
      .getByRole('link', { name: /^Lights/ })
      .click();
    await word('when').click();
    await page.locator('#panel-when').getByRole('link', { name: /^Feb/ }).click();
    await word('where').click();
    await page.getByRole('combobox', { name: 'City, region or country' }).fill('jap');
    await page
      .locator('#where-suggest')
      .getByRole('link', { name: /^Japan/ })
      .click();

    const values = (t: string) => of(sent, t).map((e) => e.value);
    expect(values('tab')).toEqual(['what', 'when', 'where']);
    expect(values('category')).toEqual(['lights']);
    expect(values('month')).toEqual(['feb']);
    expect(values('place')).toEqual(['country:japan']);
  });

  test('a place search that finds nothing is one no_results event, after a pause', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/');
    await ready(page);
    await page.locator('[data-word="where"]').click();
    await page.getByRole('combobox', { name: 'City, region or country' }).fill('Zzqx');
    expect(of(sent, 'no_results')).toHaveLength(0);
    await expect.poll(() => of(sent, 'no_results').length, { timeout: 4000 }).toBe(1);
    expect(of(sent, 'no_results')[0]?.value).toBe('zzqx');
  });

  test('?nostats turns counting off in this browser for good, and ?stats turns it back on', async ({
    page,
  }) => {
    const sent = await listen(page);
    await page.goto('/?nostats');
    await page.goto('/singapore');
    await page.goto('/japan/sapporo-snow-festival');
    await page.waitForLoadState('networkidle');
    expect(sent).toHaveLength(0);

    await page.goto('/?stats');
    await expect.poll(() => of(sent, 'pageview').length).toBe(1);
  });
});
