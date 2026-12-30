import { expect, test } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql. Counts depend on today's date, so these
// tests compare the page with itself instead of with fixed numbers.
const visibleCards = (page: import('@playwright/test').Page) =>
  page.locator('#country-list [data-card]:not([hidden])');

test.describe('Country page', () => {
  test('shows the hero, the 12-month strip, the list and Every year', async ({ page }) => {
    const res = await page.goto('/singapore');
    expect(res?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Festivals & events in Singapore' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'When are you going?' })).toBeVisible();
    await expect(page.locator('.months li')).toHaveCount(12);
    await expect(page.getByRole('heading', { name: 'Every year in Singapore' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'More places on Vivafolia' })).toBeVisible();
    await expect(page).toHaveTitle('Festivals & events in Singapore | by Vivafolia');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://vivafolia.com/singapore',
    );
    const all = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
      (s) => JSON.parse(s),
    );
    const ld = all.find((d) => d['@type'] === 'ItemList');
    expect(ld.itemListElement.length).toBeGreaterThan(0);
    const crumbs = all.find((d) => d['@type'] === 'BreadcrumbList');
    expect(crumbs.itemListElement.map((i: { name: string }) => i.name)).toEqual([
      'Vivafolia',
      'Singapore',
    ]);
  });

  test('the count line matches the cards, and every card has an official link and a source', async ({
    page,
  }) => {
    await page.goto('/singapore');
    const n = await visibleCards(page).count();
    await expect(page.locator('.count')).toHaveText(`${n} ${n === 1 ? 'listing' : 'listings'}`);
    for (const card of await visibleCards(page).all()) {
      await expect(card.getByRole('link', { name: 'Official site ↗' })).toHaveAttribute(
        'href',
        /^https:\/\//,
      );
      await expect(
        card.getByText(/^From .+ · (checked|not checked)|^Not checked yet/),
      ).toBeVisible();
    }
  });

  test('picking a month narrows the list, and picking it again clears it', async ({ page }) => {
    await page.goto('/singapore');
    const all = await visibleCards(page).count();
    // The first month with something in it, other than "everything".
    const month = page.locator('.month:not(.quiet)').first();
    const expected = Number((await month.locator('.n').textContent())?.trim());
    await month.click();
    await expect(visibleCards(page)).toHaveCount(expected);
    await expect(page.locator('#country-list')).toHaveClass(/flat/);
    expect(new URL(page.url()).search).toMatch(/month=\d+/);
    await month.click();
    await expect(visibleCards(page)).toHaveCount(all);
    expect(new URL(page.url()).search).toBe('');
  });

  test('the Festivals / Events switch and category chips filter the list', async ({ page }) => {
    await page.goto('/singapore');
    await page.getByRole('link', { name: 'Events', exact: true }).click();
    const events = await visibleCards(page).count();
    expect(events).toBeGreaterThan(0);
    // The type is coloured by kind (as on the landing page); every visible card is an event.
    await expect(visibleCards(page).locator('.tags .type:not(.event)')).toHaveCount(0);
    await page.getByRole('link', { name: 'Clear' }).click();
    expect(await visibleCards(page).count()).toBeGreaterThan(events);

    const chip = page.locator('.chip').first();
    const n = Number((await chip.locator('.chip-n').textContent())?.trim());
    await chip.click();
    await expect(visibleCards(page)).toHaveCount(n);
  });

  test('works without JavaScript: the controls are links and the list is already filtered', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/singapore?kind=event');
    const events = await visibleCards(page).count();
    expect(events).toBeGreaterThan(0);
    await expect(visibleCards(page).locator('.tags .type:not(.event)')).toHaveCount(0);
    // The month links are real links.
    await expect(page.locator('.month').first()).toHaveAttribute(
      'href',
      /\/singapore\?.*month=\d+/,
    );
    await context.close();
  });

  test('"Everything in Singapore in February" from a listing page opens that month', async ({
    page,
  }) => {
    await page.goto('/singapore?month=2');
    await expect(page.locator('#country-list')).toHaveClass(/flat/);
    for (const card of await visibleCards(page).all()) {
      await expect(card.getByText(/Feb|February/).first()).toBeVisible();
    }
  });

  test('a month with nothing says so, with a way out', async ({ page, request }) => {
    // The 18 sample listings leave some months empty; the bulk sample fills them all, so skip then.
    let empty = 0;
    for (let m = 1; m <= 12 && !empty; m++) {
      const { count } = await (
        await request.get(`/api/listings?country=singapore&month=${m}`)
      ).json();
      if (count === 0) empty = m;
    }
    test.skip(!empty, 'every month has a listing once the bulk sample is loaded');
    await page.goto(`/singapore?month=${empty}`);
    await expect(visibleCards(page)).toHaveCount(0);
    await expect(page.getByText('That doesn’t mean nothing’s on')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Suggest an event ›' })).toBeVisible();
  });

  test('hidden countries without the Coming soon flag have no page', async ({ request }) => {
    expect((await request.get('/indonesia')).status()).toBe(404);
    expect((await request.get('/nowhere')).status()).toBe(404);
  });
});
