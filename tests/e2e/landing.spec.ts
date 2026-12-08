import { expect, test } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql.
const word = (page: import('@playwright/test').Page, w: 'what' | 'where' | 'when') =>
  page.locator(`[data-word="${w}"]`);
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
    await expect(page.locator('.row').first()).toBeVisible();
    // every chip is a real link, so the page works without scripts
    await expect(page.locator('#panel-when a').first()).toHaveAttribute('href', /\?.*month=|\/$/);
    await ctx.close();
  });
});

test('a picked month shows one group named for it, never an earlier month heading', async ({
  page,
}) => {
  await page.goto('/?month=12');
  await expect(page.locator('.group h3')).toHaveCount(1);
  await expect(page.locator('.group h3')).toContainText('December 2026');
  await page.goto('/?month=1');
  await expect(page.locator('.group h3')).toHaveCount(1);
  await expect(page.locator('.group h3')).toContainText('January 2027');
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
