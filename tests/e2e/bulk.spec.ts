import { expect, test, type Page } from '@playwright/test';

// The long-list test (Sprint 2, story 5): needs the 100 listings from seed/sample_data.sql plus
// seed/sample_bulk.sql (`npm run db:seed:bulk`). Skipped when the bulk sample isn't loaded.
test.beforeAll(async ({ request }) => {
  const { count } = await (await request.get('/api/listings')).json();
  test.skip(count < 100, 'load seed/sample_bulk.sql first: npm run db:seed:bulk');
});

const ready = (page: Page) =>
  page.waitForFunction(() =>
    [...document.querySelectorAll('astro-island')].every((i) => !i.hasAttribute('ssr')),
  );
const total = async (page: Page) =>
  Number((await page.locator('#results-h').textContent())!.match(/^(\d+)/)![1]);
const rows = (page: Page) => page.locator('.rows > .card');

test.describe('Landing page with 100+ listings', () => {
  test('lists them all, but shows only 10 at first', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    expect(await total(page)).toBeGreaterThanOrEqual(100);
    await expect(rows(page)).toHaveCount(10);
    await expect(page.locator('.shown')).toHaveText(`Showing 10 of ${await total(page)}`);
  });

  test('grows 20 at a time, to the very end', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const n = await total(page);
    let shown = 10;
    while (shown < n) {
      const step = Math.min(20, n - shown);
      await expect(page.getByRole('button', { name: `Show ${step} more` })).toBeVisible();
      await page.getByRole('button', { name: `Show ${step} more` }).click();
      shown += step;
      await expect(rows(page)).toHaveCount(shown);
      await expect(page.locator('.shown')).toHaveText(`Showing ${shown} of ${n}`);
    }
    await expect(page.getByRole('button', { name: /^Show \d+ more$/ })).toHaveCount(0);
  });

  test('the top keeps its height: one line of destinations, one row of at most 10 festivals', async ({
    page,
  }) => {
    await page.goto('/');
    await ready(page);
    const dest = await page.locator('.dest-row').boundingBox();
    expect(dest!.height).toBeLessThan(80); // a single line, however many countries
    const tops = await page
      .locator('.fest-row li')
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1); // every card on one row, which scrolls sideways
    expect(await page.locator('.fest-row .fest:not(.all)').count()).toBe(10);
    await expect(page.getByRole('link', { name: /^See all \d+ festivals/ })).toBeVisible();
    // however many listings there are, the festivals row stays one card tall and the sentence area doesn't change
    expect((await page.locator('.fest-row').boundingBox())!.height).toBeLessThan(300);
    const topHeight = (await page.locator('section.top').boundingBox())!.height;
    await page.goto('/?kind=festival'); // a different list under the same sentence
    await ready(page);
    expect((await page.locator('section.top').boundingBox())!.height).toBe(topHeight);
  });

  test('"See all festivals" switches the list to festivals only', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const all = await total(page);
    await page.getByRole('link', { name: /^See all \d+ festivals/ }).click();
    await expect(page).toHaveURL(/kind=festival/);
    const festivals = await total(page);
    expect(festivals).toBeLessThan(all);
    expect(festivals).toBeGreaterThan(10);
  });

  test('picking a month or a place is quick and resets to 10', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await page.getByRole('button', { name: 'Show 20 more' }).click();
    await expect(rows(page)).toHaveCount(30);
    const t0 = Date.now();
    await page.locator('[data-word="when"]').click();
    await page.locator('#panel-when').getByRole('link', { name: /^Feb/ }).click();
    await expect(page.locator('.group > h3')).toHaveCount(1);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(await rows(page).count()).toBeLessThanOrEqual(10);
  });

  test('the first page weighs little: well under 400 KB uncompressed', async ({ request }) => {
    const body = await (await request.get('/')).body();
    expect(body.length).toBeLessThan(400_000);
  });

  test('every sample listing says it is a sample', async ({ request }) => {
    const { listings } = await (await request.get('/api/listings')).json();
    const samples = listings.filter((l: { id: string }) => l.id.startsWith('sample-'));
    expect(samples.length).toBe(82);
    for (const l of samples) expect(l.name).toMatch(/\(sample\)$/);
  });
});
