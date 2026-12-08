import { expect, test, type Page } from '@playwright/test';

// Coordinates: [lat, lon].
const SINGAPORE = { latitude: 1.2834, longitude: 103.8607 };
const SAPPORO = { latitude: 43.0618, longitude: 141.3545 };
const LONDON = { latitude: 51.5072, longitude: -0.1276 };
const TAIPEI = { latitude: 25.033, longitude: 121.5654 }; // Taiwan is hidden: not a live country

const word = (page: Page, w: 'what' | 'where' | 'when') => page.locator(`[data-word="${w}"]`);
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('astro-island')?.hasAttribute('ssr') === false);

/** The visitor taps "Use my location" and says yes: allowed only after the page has loaded. */
const allowAt = async (page: Page, where: { latitude: number; longitude: number }) => {
  await page.context().setGeolocation(where);
  await page.context().grantPermissions(['geolocation']);
};

/** Records layout shifts that no click or key caused, from the very start of the page. */
const watchShifts = (page: Page) =>
  page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[])
        if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
const shift = (page: Page) => page.evaluate(() => (window as unknown as { __cls: number }).__cls);

test.describe('POST /api/locate', () => {
  const post = (request: import('@playwright/test').APIRequestContext, data: unknown) =>
    request.post('/api/locate', { data });

  test('answers with a live country, or null', async ({ request }) => {
    expect(await (await post(request, { lat: 43.0618, lon: 141.3545 })).json()).toEqual({
      country: 'japan',
    });
    expect(await (await post(request, { lat: 1.2834, lon: 103.8607 })).json()).toEqual({
      country: 'singapore',
    });
    expect(await (await post(request, { lat: 51.5, lon: -0.12 })).json()).toEqual({
      country: null,
    });
    // Taiwan has an outline but is not live, so it answers "nothing near you yet"
    expect(await (await post(request, { lat: 25.033, lon: 121.5654 })).json()).toEqual({
      country: null,
    });
  });

  test('is never cached, and echoes no coordinates', async ({ request }) => {
    const res = await post(request, { lat: 1.28, lon: 103.86 });
    expect(res.headers()['cache-control']).toBe('no-store');
    const text = await res.text();
    expect(text).not.toContain('103');
    expect(Object.keys(JSON.parse(text))).toEqual(['country']);
  });

  test('rejects bad input', async ({ request }) => {
    expect((await post(request, { lat: 99, lon: 0 })).status()).toBe(400);
    expect((await post(request, { lat: 'x', lon: 0 })).status()).toBe(400);
    expect((await request.post('/api/locate', { data: 'nope' })).status()).toBe(400);
    expect((await request.get('/api/locate')).status()).toBe(404); // the address takes POST only
  });
});

test.describe('Use my location', () => {
  test('sets the country and says so, and "Show anywhere instead" undoes it', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await allowAt(page, SINGAPORE);
    await page.getByRole('button', { name: 'Use my location' }).first().click();
    await expect(word(page, 'where')).toContainText('in Singapore');
    await expect(page.locator('.status')).toContainText('Showing Singapore, where you are now.');
    await expect(page).toHaveURL(/country=singapore/);
    await page.getByRole('link', { name: 'Show anywhere instead' }).click();
    await expect(word(page, 'where')).toContainText('anywhere');
  });

  test('is offered in the where panel too', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await allowAt(page, SINGAPORE);
    await word(page, 'where').click();
    await page.locator('#panel-where').getByRole('button', { name: 'Use my location' }).click();
    await expect(word(page, 'where')).toContainText('in Singapore');
  });
});

test.describe('Outside the live countries', () => {
  test('stays on anywhere and offers to suggest an event', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await allowAt(page, LONDON);
    await page.getByRole('button', { name: 'Use my location' }).first().click();
    await expect(page.locator('.status')).toContainText('Nothing’s listed near you yet');
    await expect(page.getByRole('link', { name: 'Suggest an event near you' })).toBeVisible();
    await expect(word(page, 'where')).toContainText('anywhere');
  });
});

test.describe('A country that is not live yet', () => {
  test('counts as nothing near you yet', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await allowAt(page, TAIPEI);
    await page.getByRole('button', { name: 'Use my location' }).first().click();
    await expect(page.locator('.status')).toContainText('Nothing’s listed near you yet');
  });
});

test.describe('Location not allowed', () => {
  test('says so kindly', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await page.getByRole('button', { name: 'Use my location' }).first().click();
    await expect(page.locator('.status')).toContainText('couldn’t get your location');
  });

  test('the page never asks on its own', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __asked: number }).__asked = 0;
      const geo = navigator.geolocation;
      geo.getCurrentPosition = () => {
        (window as unknown as { __asked: number }).__asked++;
      };
    });
    await page.goto('/');
    await ready(page);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(0);
  });
});

test.describe('Starting destination', () => {
  test('a picked destination is remembered and applied next visit, with no layout shift', async ({
    page,
  }) => {
    await page.goto('/');
    await ready(page);
    await word(page, 'where').click();
    await page.getByRole('combobox', { name: 'City, region or country' }).fill('south ko');
    await page
      .locator('#where-suggest')
      .getByRole('link', { name: /^South Korea/ })
      .click();
    await expect(word(page, 'where')).toContainText('in South Korea');

    await watchShifts(page);
    await page.goto('/');
    await ready(page);
    await expect(word(page, 'where')).toContainText('in South Korea');
    await expect(page).toHaveURL(/country=south-korea/);
    await expect(page.locator('html')).not.toHaveClass(/vf-saved/);
    await page.waitForTimeout(600);
    expect(await shift(page)).toBeLessThan(0.01);
  });

  test('"anywhere" can be the saved choice too', async ({ page }) => {
    await page.goto('/?country=japan');
    await ready(page);
    await page.getByRole('link', { name: 'Clear my picks' }).first().click();
    await page.goto('/');
    await ready(page);
    await expect(word(page, 'where')).toContainText('anywhere');
    await expect(page).not.toHaveURL(/country=/);
  });

  test('a destination in the link always wins over the saved one', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('vf-destination', '{"type":"country","slug":"japan"}'),
    );
    await page.goto('/?country=singapore');
    await ready(page);
    await expect(word(page, 'where')).toContainText('in Singapore');
  });

  test('a saved country that is no longer live is ignored', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('vf-destination', '{"type":"country","slug":"taiwan"}'),
    );
    await page.goto('/');
    await ready(page);
    await expect(word(page, 'where')).toContainText('anywhere');
    await expect(page.locator('html')).not.toHaveClass(/vf-saved/);
  });

  test('a first visit has no layout shift either', async ({ page }) => {
    await watchShifts(page);
    await page.goto('/');
    await ready(page);
    await page.waitForTimeout(600);
    expect(await shift(page)).toBeLessThan(0.01);
  });

  test('works with JavaScript off: the content is there, saved or not', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Show me');
    await expect(page.locator('.card').first()).toBeVisible();
    await ctx.close();
  });
});

test.describe('Location already allowed', () => {
  test.use({ permissions: ['geolocation'], geolocation: SAPPORO });

  test('a returning visitor who allowed it starts where they are, without a jump', async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem('vf-located', '1'));
    await watchShifts(page);
    await page.goto('/');
    await ready(page);
    await expect(word(page, 'where')).toContainText('in Japan');
    await expect(page.locator('.status')).toContainText('where you are now');
    await page.waitForTimeout(600);
    expect(await shift(page)).toBeLessThan(0.01);
  });

  test('a first visit with permission already given also starts there', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await expect(word(page, 'where')).toContainText('in Japan');
  });
});
