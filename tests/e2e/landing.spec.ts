import { expect, test } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql.
const word = (page: import('@playwright/test').Page, w: 'what' | 'where' | 'when') =>
  page.locator(`[data-word="${w}"]`);
const ready = (page: import('@playwright/test').Page) =>
  page.waitForFunction(() => document.querySelector('astro-island')?.hasAttribute('ssr') === false);
const total = async (page: import('@playwright/test').Page) =>
  Number((await page.locator('#results-h').textContent())!.match(/^(\d+)/)![1]);

test.describe('Landing page: sentence search', () => {
  test('starts as "everything, anywhere, coming up next" over the whole list', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      /Show me everything\W*, anywhere\W*, coming up next\W*\./,
    );
    expect(await total(page)).toBeGreaterThan(5);
  });

  test('picks combine, the list follows, the URL mirrors them and a tapped chip clears', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.landing')).toBeVisible();
    await page.waitForFunction(
      () => document.querySelector('astro-island')?.hasAttribute('ssr') === false,
    );
    const all = await total(page);

    await word(page, 'where').click();
    await page.getByRole('combobox', { name: 'City, region or country' }).fill('jap');
    await page
      .locator('#where-suggest')
      .getByRole('link', { name: /^Japan/ })
      .click();
    await expect(word(page, 'where')).toContainText('in Japan');
    await expect(page).toHaveURL(/country=japan/);
    const japan = await total(page);
    expect(japan).toBeLessThan(all);

    await word(page, 'what').click();
    const lights = page.locator('#panel-what').getByRole('link', { name: /^Lights/ });
    await lights.click();
    await expect(word(page, 'what')).toContainText('light festivals');
    await expect(page).toHaveURL(/category=lights/);
    expect(await total(page)).toBeLessThanOrEqual(japan);

    await word(page, 'when').click();
    await page.locator('#panel-when').getByRole('link', { name: /^Feb/ }).click();
    await expect(word(page, 'when')).toContainText('in February');
    await expect(page).toHaveURL(/month=2/);

    await word(page, 'what').click();
    await lights.click(); // tap the chosen chip: it clears
    await expect(word(page, 'what')).toContainText('everything');
    await expect(page).not.toHaveURL(/category=/);
  });

  test('Escape closes a panel and Clear my picks resets everything', async ({ page }) => {
    await page.goto('/?country=japan&month=2');
    await page.waitForFunction(
      () => document.querySelector('astro-island')?.hasAttribute('ssr') === false,
    );
    await word(page, 'what').click();
    await expect(page.locator('#panel-what')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#panel-what')).toBeHidden();
    await page.getByRole('link', { name: 'Clear my picks' }).first().click();
    await expect(page).toHaveURL(/\/$/);
    await expect(word(page, 'where')).toContainText('anywhere');
  });

  test('where search finds a city', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(
      () => document.querySelector('astro-island')?.hasAttribute('ssr') === false,
    );
    await word(page, 'where').click();
    await page.getByRole('combobox', { name: 'City, region or country' }).fill('sapp');
    await page
      .locator('#where-suggest')
      .getByRole('link', { name: /^Sapporo/ })
      .click();
    await expect(word(page, 'where')).toContainText('in Sapporo');
    await expect(page).toHaveURL(/place=sapporo/);
  });

  test('the picks in the link are rendered by the server, with JavaScript off', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/?country=japan&category=lights&month=2');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      /Show me light festivals\W*, in Japan\W*, in February\W*\./,
    );
    await expect(page.locator('.card').first()).toBeVisible();
    // every chip is a real link, so the page works without scripts
    await expect(page.locator('#panel-when a').first()).toHaveAttribute('href', /\?.*month=|\/$/);
    await ctx.close();
  });
});

test('a picked month shows one group named for it, never an earlier month heading', async ({
  page,
}) => {
  await page.goto('/?month=12');
  await expect(page.locator('.group > h3')).toHaveCount(1);
  await expect(page.locator('.group > h3')).toContainText('December 2026');
  await page.goto('/?month=1');
  await expect(page.locator('.group > h3')).toHaveCount(1);
  await expect(page.locator('.group > h3')).toContainText('January 2027');
});

test('the where panel is a search with Popular cities, no country or region lists', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(
    () => document.querySelector('astro-island')?.hasAttribute('ssr') === false,
  );
  await word(page, 'where').click();
  const panel = page.locator('#panel-where');
  await expect(panel.getByRole('link', { name: 'Anywhere' })).toBeVisible();
  await expect(panel.getByText('Popular:')).toBeVisible();
  await expect(panel.getByText('Southeast Asia')).toHaveCount(0);
  const box = page.getByRole('combobox', { name: 'City, region or country' });
  await box.fill('hok');
  await expect(page.locator('#where-suggest')).toContainText('Region · Japan');
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(page).toHaveURL(/place=hokkaido/);
});

test('the category and month pills stay on one row on desktop', async ({ page, viewport }) => {
  test.skip((viewport?.width ?? 0) < 700, 'phones use a two-row grid');
  await page.goto('/');
  await page.waitForFunction(
    () => document.querySelector('astro-island')?.hasAttribute('ssr') === false,
  );
  for (const [w, panel] of [
    ['what', '#panel-what'],
    ['when', '#panel-when'],
  ] as const) {
    await word(page, w).click();
    const tops = await page
      .locator(`${panel} .chip`)
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size, w).toBe(1);
  }
});

test.describe('Landing page: destination row, festivals, list and tiles', () => {
  test('there is no "Or start with a destination" row', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await expect(page.getByText('Or start with a destination')).toHaveCount(0);
    await expect(page.locator('.dest-row')).toHaveCount(0);
  });

  test('festivals slider: arrows move the row, each greys out at its end, no scrollbar', async ({
    page,
  }) => {
    await page.goto('/');
    await ready(page);
    const row = page.locator('.fest-row');
    const prev = page.getByRole('button', { name: 'Previous festivals' });
    const next = page.getByRole('button', { name: 'Next festivals' });
    const overflows = await row.evaluate((el) => el.scrollWidth > el.clientWidth + 10);
    test.skip(!overflows, 'all the festival cards fit, so there is nothing to slide');
    await expect(next).toBeVisible();
    await expect(prev).toBeDisabled();
    await next.click();
    await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50);
    await expect(prev).toBeEnabled();
    for (let i = 0; i < 15 && (await next.isEnabled()); i++) {
      await next.click();
      await page.waitForTimeout(450);
    }
    await expect(next).toBeDisabled();
    await prev.click();
    await expect(next).toBeEnabled();
    expect(await row.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none');
  });

  test('the mouse wheel scrolls the festivals row sideways, and the date sits on the picture', async ({
    page,
  }, info) => {
    await page.goto('/');
    await ready(page);
    const row = page.locator('.fest-row');
    const overflows = await row.evaluate((el) => el.scrollWidth > el.clientWidth + 10);
    if (info.project.name === 'desktop' && overflows) {
      await row.hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50);
    }
    const tile = page.locator('.card .tile').first();
    await expect(tile.locator('.art svg')).toHaveCount(1); // the category picture is behind the date
    const [day, month] = await Promise.all([
      tile.locator('.day').boundingBox(),
      tile.locator('.month').boundingBox(),
    ]);
    expect(day!.y).toBeLessThan(month!.y); // day over month
  });

  test('festivals row: cards, and picking one shows it with the events during it', async ({
    page,
  }) => {
    await page.goto('/');
    await ready(page);
    await expect(page.getByRole('heading', { name: 'Festivals coming up' })).toBeVisible();
    const cards = page.locator('.fest-row .fest:not(.all)');
    expect(await cards.count()).toBeGreaterThan(1);
    expect(await cards.count()).toBeLessThanOrEqual(10);
    const withEvents = page.locator('.fest', { hasText: /\d+ events? listed during it/ }).first();
    const name = await withEvents.locator('b').textContent();
    await withEvents.click();
    await expect(page).toHaveURL(/festival=/);
    await expect(page.locator('.during-line')).toContainText(name!);
    await expect(page.locator('.card').first()).toContainText(name!);
    expect(await total(page)).toBeGreaterThan(1);
    await withEvents.click(); // tap again: back to everything
    await expect(page).not.toHaveURL(/festival=/);
  });

  test('heading says "while you\'re there" once a place is picked', async ({ page }) => {
    await page.goto('/?country=singapore');
    await expect(page.getByRole('heading', { name: 'Festivals while you’re there' })).toBeVisible();
  });

  test('the All / Festivals / Events switch filters the list', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const all = await total(page);
    await page.locator('.kinds').getByRole('link', { name: 'Festivals' }).click();
    await expect(page).toHaveURL(/kind=festival/);
    const festivals = await total(page);
    expect(festivals).toBeLessThan(all);
    await expect(page.locator('.tags', { hasText: /^Event/ })).toHaveCount(0);
    await page.locator('.kinds').getByRole('link', { name: 'Events' }).click();
    expect(await total(page)).toBe(all - festivals);
  });

  test('shows 10 first, then more in steps, with a count', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const n = await total(page);
    test.skip(n <= 10, 'needs more than 10 listings');
    await expect(page.locator('.rows > .card')).toHaveCount(10);
    await expect(page.locator('.shown')).toHaveText(`Showing 10 of ${n}`);
    await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
    await expect(page.locator('.rows > .card')).toHaveCount(Math.min(30, n));
    await expect(page.locator('.shown')).toHaveText(`Showing ${Math.min(30, n)} of ${n}`);
  });

  test('a row has its facts, a map link and the official site', async ({ page }) => {
    await page.goto('/?country=singapore');
    const card = page.locator('.card').first();
    await expect(card.getByRole('link', { name: 'Official site ↗' })).toHaveAttribute(
      'href',
      /^https?:/,
    );
    await expect(card.locator('.source')).toContainText(/From .+ · checked|Not checked yet/);
    // the source line sits under the Official site button
    const [btn, src] = await Promise.all([
      card.locator('.official').boundingBox(),
      card.locator('.source').boundingBox(),
    ]);
    expect(src!.y).toBeGreaterThan(btn!.y + btn!.height - 1);
    await expect(card.locator('.name a')).toHaveAttribute('href', /^\/singapore\//);
  });

  test('an empty pick says so, with a way out and a way to suggest', async ({ page }) => {
    await page.goto('/?category=food&month=7');
    await expect(
      page.getByRole('heading', { name: 'Nothing listed for those picks yet' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Suggest an event' }).first()).toBeVisible();
    await page.locator('.empty').getByRole('link', { name: 'Clear my picks' }).click();
    await expect(page.locator('.empty')).toHaveCount(0);
  });

  test('browse by destination tiles open the Country pages', async ({ page }) => {
    await page.goto('/');
    const tiles = page.locator('.browse .tile');
    expect(await tiles.count()).toBeGreaterThanOrEqual(5);
    await expect(page.getByText('Gathered by a traveller, for travellers')).toBeVisible();
    await tiles.filter({ hasText: 'Japan' }).click();
    await expect(page).toHaveURL(/\/japan$/);
  });
});
