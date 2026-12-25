import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set (see .dev.vars.example); skipped otherwise.
test.describe('Dashboard (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('shows the five numbers, the lists and the cards', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      /^Good (morning|afternoon|evening)$/,
    );
    for (const label of [
      'Page views · 30 days',
      'Published',
      'Drafts',
      'Due for re-check',
      'Inbox',
    ])
      await expect(page.locator('.stat .label', { hasText: label }).first()).toBeVisible();
    for (const h of [
      'Due for re-check',
      'Next editions',
      'Clicks to official sites',
      'Inbox',
      'Coverage',
    ])
      await expect(page.getByRole('heading', { level: 2, name: h })).toBeVisible();
    // A published count that matches the sample data, and numbers that are never "NaN" or "undefined".
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/NaN|undefined|null/);
    expect(Number(await page.locator('[data-stat="published"]').innerText())).toBeGreaterThan(0);
  });

  test('the numbers link where they say, and the search goes to Listings', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('link', { name: /Due for re-check/ }).first()).toHaveAttribute(
      'href',
      '/admin/listings?due=1',
    );
    await expect(page.getByRole('link', { name: 'Open inbox' })).toHaveAttribute(
      'href',
      '/admin/inbox',
    );
    await page.getByRole('searchbox', { name: 'Search' }).fill('sapporo');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/admin\/listings\?q=sapporo/);
  });

  test('works on a tablet without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(wide).toBe(false);
  });
});
