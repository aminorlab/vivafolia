import { expect, test, type Page } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql.
const ready = (page: Page) =>
  page.waitForFunction(() =>
    [...document.querySelectorAll('astro-island')].every((i) => !i.hasAttribute('ssr')),
  );
const pill = (page: Page) => page.locator('.site-header .pill');
const word = (page: Page, w: 'what' | 'where' | 'when') => page.locator(`[data-word="${w}"]`);
const panel = (page: Page) => page.getByRole('dialog', { name: 'Choose a destination' });

test.describe('GET /api/destinations', () => {
  test('lists the live countries with counts, and the places', async ({ request }) => {
    const res = await request.get('/api/destinations');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('s-maxage=300');
    const body = await res.json();
    const sg = body.countries.find((c: { slug: string }) => c.slug === 'singapore');
    expect(sg.count).toBeGreaterThan(1);
    expect(body.countries.map((c: { slug: string }) => c.slug)).not.toContain('taiwan');
    expect(body.places.length).toBeGreaterThan(3);
  });
});

test.describe('Header destination picker', () => {
  test('shows "All destinations", and opens a panel with search and countries by region', async ({
    page,
  }) => {
    await page.goto('/');
    await ready(page);
    await expect(pill(page)).toContainText('All destinations');
    await pill(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByPlaceholder('City, region or country')).toBeFocused();
    await expect(panel(page)).toContainText('Southeast Asia');
    await expect(panel(page).getByRole('link', { name: /^Singapore\s*\d+/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(pill(page)).toBeFocused();
  });

  test('on the landing page it is the same choice as the sentence, both ways', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await pill(page).click();
    await panel(page)
      .getByRole('link', { name: /^Japan/ })
      .click();
    await expect(word(page, 'where')).toContainText('in Japan');
    await expect(pill(page)).toContainText('Japan');
    await expect(page).toHaveURL(/country=japan/);

    // change it from the sentence: the pill follows
    await word(page, 'where').click();
    await page.getByRole('combobox', { name: 'City, region or country' }).first().fill('south ko');
    await page
      .locator('#where-suggest')
      .getByRole('link', { name: /^South Korea/ })
      .click();
    await expect(pill(page)).toContainText('South Korea');

    // and back to everywhere
    await pill(page).click();
    await panel(page).getByRole('link', { name: 'All destinations' }).click();
    await expect(word(page, 'where')).toContainText('anywhere');
    await expect(pill(page)).toContainText('All destinations');
  });

  test('searching in the picker finds a city', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await pill(page).click();
    await panel(page).getByRole('combobox').fill('sapp');
    await panel(page)
      .getByRole('link', { name: /^Sapporo/ })
      .click();
    await expect(word(page, 'where')).toContainText('in Sapporo');
    await expect(pill(page)).toContainText('Sapporo');
    await expect(page).toHaveURL(/place=sapporo/);
  });

  test('a link with a place shows it in the picker from the first paint', async ({ page }) => {
    await page.goto('/?country=singapore');
    await expect(pill(page)).toContainText('Singapore');
  });

  test('Country and listing pages show their country, and choosing another goes there', async ({
    page,
  }) => {
    await page.goto('/japan');
    await ready(page);
    await expect(pill(page)).toContainText('Japan');
    await pill(page).click();
    await panel(page)
      .getByRole('link', { name: /^Singapore/ })
      .click();
    await expect(page).toHaveURL(/\/singapore$/);
    await expect(pill(page)).toContainText('Singapore');

    const first = page.locator('a[href^="/singapore/"]').first();
    await first.click();
    await expect(pill(page)).toContainText('Singapore');
  });

  test('what you choose anywhere is where the landing page starts next time', async ({ page }) => {
    await page.goto('/japan');
    await ready(page);
    await pill(page).click();
    await panel(page)
      .getByRole('link', { name: /^South Korea/ })
      .click();
    await expect(page).toHaveURL(/south-korea$/);
    await page.goto('/');
    await ready(page);
    await expect(word(page, 'where')).toContainText('in South Korea');
    await expect(pill(page)).toContainText('South Korea');
  });

  test('a page about no place shows the saved choice, without moving anything beside it', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('vf-destination', '{"type":"country","slug":"south-korea"}');
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[])
          if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/nowhere'); // the 404 page says nothing about a place
    const links = page.locator('.site-header .suggest:visible, .site-header .menu summary:visible');
    const before = await pill(page).boundingBox();
    const linkBefore = await links.boundingBox();
    await ready(page);
    await expect(pill(page)).toContainText('South Korea');
    const after = await pill(page).boundingBox();
    expect(after!.width).toBe(before!.width);
    expect((await links.boundingBox())!.x).toBe(linkBefore!.x);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(
      0.01,
    );
  });

  test('a saved choice that is not live any more is ignored', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('vf-destination', '{"type":"country","slug":"taiwan"}'),
    );
    await page.goto('/nowhere');
    await ready(page);
    await page.waitForTimeout(400);
    await expect(pill(page)).toContainText('All destinations');
  });

  test('the Categories link opens the what panel on the landing page', async ({
    page,
    viewport,
  }) => {
    await page.goto('/singapore');
    if ((viewport?.width ?? 0) <= 760) await page.locator('.menu summary').click();
    await page.locator('.site-header a', { hasText: 'Categories' }).locator('visible=true').click();
    await expect(page).toHaveURL(/#categories$/);
    await ready(page);
    await expect(page.locator('#panel-what')).toBeVisible();
  });

  test('on phones the links live in a Menu', async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 0) > 760, 'desktop shows the links in the header');
    await page.goto('/');
    await expect(page.locator('.site-header .links')).toBeHidden();
    await page.locator('.menu summary').click();
    await expect(page.locator('.menu-panel').getByRole('link', { name: 'About' })).toBeVisible();
    await expect(
      page.locator('.menu-panel').getByRole('link', { name: 'Suggest an event' }),
    ).toBeVisible();
  });

  test('on desktop the links and Suggest an event are in the header', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) <= 760, 'phones use the Menu');
    await page.goto('/');
    for (const name of ['Categories', 'About', 'For organisers']) {
      await expect(page.locator('.site-header .links').getByRole('link', { name })).toBeVisible();
    }
    await expect(page.locator('.site-header .suggest')).toHaveAttribute(
      'href',
      '/contact?type=suggest',
    );
  });

  test('works without JavaScript: the pill is a link to the landing page', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/japan');
    await expect(pill(page)).toContainText('Japan');
    await expect(pill(page)).toHaveAttribute('href', '/');
    await ctx.close();
  });
});
