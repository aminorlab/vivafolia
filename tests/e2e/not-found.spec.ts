import { expect, test } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql (Taiwan is hidden with coming_soon on).
test.describe('404 and Coming soon', () => {
  test('a hidden country with the flag shows Coming soon, not indexed', async ({ page }) => {
    const res = await page.goto('/taiwan');
    expect(res?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Taiwan is on its way.' }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('link', { name: 'Organisers: list your event ›' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Travelling sooner?' })).toBeVisible();
  });

  for (const path of [
    '/indonesia',
    '/singapore/not-a-real-listing',
    '/a/b/c',
    '/coming-soon/taiwan',
  ]) {
    test(`${path} is a real 404 with the friendly page`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('not here');
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.getByRole('link', { name: 'See what’s on' })).toBeVisible();
    });
  }

  test('the home page lists the live countries', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('link', { name: /Singapore/ }).first()).toBeVisible();
  });
});
