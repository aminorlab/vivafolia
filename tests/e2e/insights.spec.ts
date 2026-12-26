import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set (see .dev.vars.example); skipped otherwise.
test.describe('Insights (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('shows every block and never prints NaN or undefined', async ({ page }) => {
    await page.goto('/admin/insights');
    await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
    for (const label of [
      'Visitors',
      'Page views',
      'Listings opened',
      'Clicks to official sites',
      'From abroad',
    ])
      await expect(page.locator('.stat .label', { hasText: label })).toBeVisible();
    for (const h of ['Page views per day', "Where they're looking", 'Top listings'])
      await expect(page.getByRole('heading', { level: 2, name: h })).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(/NaN|undefined|null/);
  });

  test('the period buttons, the destination menu and the sidebar link work', async ({ page }) => {
    await page.goto('/admin/insights');
    await expect(page.getByRole('link', { name: 'Insights' }).first()).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('button', { name: '90 days' }).click();
    await expect(page).toHaveURL(/range=90/);
    await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.selectOption('select[name="country"]', { index: 1 });
    await expect(page).toHaveURL(/country=/);
    await expect(page.getByText('Searches and sources are for the whole site')).toBeVisible();
  });

  test('Download CSV gives a spreadsheet', async ({ request }) => {
    const res = await request.get('/api/admin/insights/csv?range=30');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    expect(res.headers()['content-disposition']).toContain('vivafolia-insights-');
    expect(await res.text()).toContain('Section,Item,Value');
  });

  test('the Dashboard page-views number links here', async ({ page }) => {
    await page.goto('/admin');
    await page.getByRole('link', { name: /Page views · 30 days/ }).click();
    await expect(page).toHaveURL(/\/admin\/insights/);
  });
});
